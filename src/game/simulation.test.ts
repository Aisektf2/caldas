import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CALDAS_BUILDINGS,
  CALDAS_CENTER,
  CALDAS_KIOSCO_XZ,
  CALDAS_OFFLINE_PLACES,
  CALDAS_ROAD_NODES,
  CALDAS_ROAD_SEGMENTS,
  CALDAS_STATIC_COLLIDERS,
  CALDAS_URBAN_BOUNDS,
  elevationMetersAtXZ,
  findNearestRoadNodeXZ,
  findShortestRoadPath,
  getRoadNameAtXZ,
  getRoadNodeById,
  getSectorName,
  groundHeightAtXZ,
  haversineMeters,
  latLngToMetersXZ,
  latToZ,
  lngToX,
  metersXZToLatLng,
} from './geo.ts';
import {
  activateMission,
  buildMissionsFromAnchors,
  findNearestAvailableMission,
  stepActiveMission,
} from './missions.ts';
import {
  exitVehicle,
  findNearestStealableVehicle,
  hijackVehicle,
  pushPointOutOfWorld,
  resolveCollisions,
  stepPlayerOnFoot,
  stepPolicePursuitAndEscape,
  stepTrafficAI,
  stepVehiclePhysics,
} from './physics.ts';
import {
  CALDAS_SIGNALIZED_NODES,
  getSignalStateAt,
  mustStopForSignal,
} from './trafficSignals.ts';
import type { InputSnapshot } from './types.ts';
import {
  createInitialWeather,
  cycleWeather,
  getWeatherModifiers,
  stepWeather,
} from './weather.ts';
import { createChaseCameraState, stepChaseCamera } from './camera.ts';
import {
  createInitialPedestrians,
  createInitialPlayer,
  createInitialVehicles,
} from './worldInit.ts';

test('geo: latLng <-> metersXZ round-trips cleanly and keeps Parque Principal flat', () => {
  const sample = { lat: 6.0935, lng: -75.6321 };
  const xz = latLngToMetersXZ(sample.lat, sample.lng);
  const back = metersXZToLatLng(xz.x, xz.z);
  assert.ok(Math.abs(back.lat - sample.lat) < 1e-7);
  assert.ok(Math.abs(back.lng - sample.lng) < 1e-7);

  assert.equal(groundHeightAtXZ(0, 0), 0);
  assert.equal(elevationMetersAtXZ(0, 0), 1753);
  assert.ok(groundHeightAtXZ(-420, 0) > 2.5, 'Cristo Rey mid-slope rises above center');
  assert.ok(groundHeightAtXZ(-560, 0) > 6, 'Cristo Rey upper ridge rises prominently above center');
});

test('geo: 1:1 real Caldas dataset has >1500 polygon buildings, connected street graph, and real POIs', () => {
  assert.ok(
    CALDAS_BUILDINGS.length >= 1500,
    `Expected >= 1500 real Caldas polygon buildings, got ${CALDAS_BUILDINGS.length}`
  );
  assert.ok(
    CALDAS_ROAD_SEGMENTS.length >= 400,
    `Expected >= 400 real Caldas road segments, got ${CALDAS_ROAD_SEGMENTS.length}`
  );
  assert.ok(
    CALDAS_ROAD_NODES.length >= 250,
    `Expected >= 250 connected drivable road nodes, got ${CALDAS_ROAD_NODES.length}`
  );
  assert.ok(
    CALDAS_OFFLINE_PLACES.length >= 40,
    `Expected >= 40 real offline Caldas POIs, got ${CALDAS_OFFLINE_PLACES.length}`
  );
  assert.ok(
    CALDAS_STATIC_COLLIDERS.length > CALDAS_BUILDINGS.length,
    'Static colliders must include real polygon buildings + Parque Principal landmarks'
  );
  assert.ok(
    CALDAS_STATIC_COLLIDERS.some((c) => c.kind === 'poly'),
    'Buildings must use exact 2D polygon colliders'
  );
});

test('geo: sector labels are concise without redundant Caldas/Antioquia or coordinates', () => {
  const centerLabel = getSectorName(CALDAS_CENTER.lat, CALDAS_CENTER.lng);
  assert.equal(centerLabel, 'Parque Principal');
  const samplePoints = [
    { lat: 6.0928, lng: -75.6355 },
    { lat: 6.0975, lng: -75.634 },
    { lat: 6.086, lng: -75.635 },
    { lat: 6.0918, lng: -75.6395 },
    { lat: 6.0918, lng: -75.631 },
  ];
  for (const pt of samplePoints) {
    const name = getSectorName(pt.lat, pt.lng);
    assert.ok(!/caldas|antioquia|°|·/i.test(name), `Sector name "${name}" must stay concise`);
  }
});

test('geo: 1:1 real Caldas street names and landmark polygons match Caldas geography', () => {
  const northStreet = getRoadNameAtXZ(0, -36);
  const southStreet = getRoadNameAtXZ(0, 38);
  const eastStreet = getRoadNameAtXZ(40, 0);
  assert.ok(
    /129/i.test(northStreet),
    `Expected Calle 129 Sur north of Parque Principal, got "${northStreet}"`
  );
  assert.ok(
    /130/i.test(southStreet),
    `Expected Calle 130 Sur south of Parque Principal, got "${southStreet}"`
  );
  assert.ok(
    /49|50/i.test(eastStreet),
    `Expected Carrera 49/50 east of Parque Principal, got "${eastStreet}"`
  );

  const catedral = CALDAS_BUILDINGS.find((b) => b.id === 'bldg-catedral');
  assert.ok(catedral, 'Real Catedral Nuestra Señora de las Mercedes polygon must exist');
  assert.ok(catedral.x < -40, 'Catedral must sit on the west side of Parque Principal');
  assert.ok(catedral.polygon && catedral.polygon.length >= 4, 'Catedral must have exact polygon vertices');
});

test('trafficSignals: real Caldas intersections cycle NS/EW phases and stop red-light traffic', () => {
  assert.ok(CALDAS_SIGNALIZED_NODES.length >= 8);
  const firstNode = CALDAS_SIGNALIZED_NODES[0].nodeId;
  const s0 = getSignalStateAt(firstNode, 1.0);
  const sMid = getSignalStateAt(firstNode, 16.0);
  assert.notEqual(s0.ns, sMid.ns, 'Signal phase should alternate between NS green and red');
  assert.equal(mustStopForSignal(firstNode, 0, 10, 1.0), s0.ns !== 'green');
  assert.equal(mustStopForSignal(firstNode, 10, 0, 1.0), s0.ew !== 'green');
});

test('physics: exact polygon and landmark colliders block player from entering Kiosco and Catedral', () => {
  const pushedKiosk = pushPointOutOfWorld(CALDAS_KIOSCO_XZ.x + 1.0, CALDAS_KIOSCO_XZ.z, 0.58);
  assert.equal(pushedKiosk.hit, true);
  assert.ok(
    Math.hypot(pushedKiosk.x - CALDAS_KIOSCO_XZ.x, pushedKiosk.z - CALDAS_KIOSCO_XZ.z) >= 5.5,
    'Player must be pushed outside Kiosco podium'
  );

  const catedral = CALDAS_BUILDINGS.find((b) => b.id === 'bldg-catedral');
  assert.ok(catedral);
  const pushedCat = pushPointOutOfWorld(catedral.x, catedral.z, 0.58);
  assert.equal(pushedCat.hit, true, 'Exact polygon collider must block Catedral interior');
});

test('physics: NPC vehicle stops politely and honks instead of running over stationary player', () => {
  const player = createInitialPlayer();
  const vehicles = createInitialVehicles();
  const peds = createInitialPedestrians();

  // Pick a real connected road edge with >= 25m straight run
  let fromNode = CALDAS_ROAD_NODES[0];
  let toNode = getRoadNodeById(fromNode.neighbors[0])!;
  for (const n of CALDAS_ROAD_NODES) {
    for (const nbId of n.neighbors) {
      const nb = getRoadNodeById(nbId);
      if (nb && haversineMeters(n, nb) >= 28) {
        fromNode = n;
        toNode = nb;
        break;
      }
    }
    if (haversineMeters(fromNode, toNode) >= 28) break;
  }

  const fx = lngToX(fromNode.lng);
  const fz = latToZ(fromNode.lat);
  const tx = lngToX(toNode.lng);
  const tz = latToZ(toNode.lat);
  const dx = tx - fx;
  const dz = tz - fz;
  const edgeLen = Math.hypot(dx, dz);
  const ux = dx / edgeLen;
  const uz = dz / edgeLen;

  // Place NPC at start of edge heading toward toNode, and player standing 15m ahead along the exact road
  const playerLL = metersXZToLatLng(fx + ux * 15, fz + uz * 15);
  player.lat = playerLL.lat;
  player.lng = playerLL.lng;
  player.hp = 100;

  const npcTaxi = vehicles.find((v) => v.occupiedBy === 'npc' && v.kind !== 'police');
  assert.ok(npcTaxi);
  npcTaxi.lat = fromNode.lat;
  npcTaxi.lng = fromNode.lng;
  npcTaxi.heading = Math.atan2(uz, ux);
  npcTaxi.speed = 11;
  npcTaxi.aiTargetNodeId = toNode.id;

  let honkCount = 0;
  for (let i = 0; i < 90; i++) {
    stepTrafficAI([npcTaxi], player, 1.0, 0.05, 5.0, {
      onNpcHonk: () => {
        honkCount += 1;
      },
    });
    resolveCollisions([npcTaxi], player, peds, 0.05);
  }

  assert.equal(player.hp, 100, 'Polite NPC must never injure stationary player');
  assert.ok(npcTaxi.speed < 0.8, `Expected NPC to brake to a stop, got speed=${npcTaxi.speed}`);
  assert.ok(honkCount >= 1, 'Stopped NPC should honk at player blocking the street');
});

test('geo: A* shortest road path connects Parque Principal to Estadio Municipal across real streets', () => {
  const estadioNode = findNearestRoadNodeXZ(360, 290, 1);
  assert.ok(estadioNode);
  const path = findShortestRoadPath(CALDAS_CENTER, estadioNode);
  assert.ok(path.length >= 6, `Expected multi-segment real street path, got ${path.length} points`);
  assert.ok(haversineMeters(path[path.length - 1], estadioNode) < 2);
});

test('physics: player walks on foot, enters vehicle, drives, and exits safely', () => {
  const player = createInitialPlayer();
  const vehicles = createInitialVehicles();
  const peds = createInitialPedestrians();

  const walkInput: InputSnapshot = {
    up: true,
    down: false,
    left: false,
    right: false,
    sprintOrBrake: true,
    interactJustPressed: false,
    honkJustPressed: false,
    missionJustPressed: false,
  };

  const startPos = { lat: player.lat, lng: player.lng };
  for (let i = 0; i < 20; i++) {
    stepPlayerOnFoot(player, walkInput, 0.05, CALDAS_URBAN_BOUNDS, -Math.PI / 2);
  }
  assert.ok(haversineMeters(startPos, player) > 3.5);
  assert.ok(player.stamina < 100);

  const heroTaxi = vehicles.find((v) => v.id === 'veh-hero-taxi');
  assert.ok(heroTaxi);
  player.lat = heroTaxi.lat;
  player.lng = heroTaxi.lng;

  const nearest = findNearestStealableVehicle(player.lat, player.lng, vehicles);
  assert.equal(nearest?.id, heroTaxi.id);

  const boarded = hijackVehicle(player, heroTaxi, peds);
  assert.equal(boarded, true);
  assert.equal(player.vehicleId, heroTaxi.id);
  assert.equal(heroTaxi.occupiedBy, 'player');

  const beforeDrive = { lat: heroTaxi.lat, lng: heroTaxi.lng };
  for (let i = 0; i < 40; i++) {
    stepVehiclePhysics(
      heroTaxi,
      1,
      0.2,
      false,
      1,
      0.05,
      CALDAS_URBAN_BOUNDS
    );
  }
  assert.ok(heroTaxi.speed > 10);
  assert.ok(haversineMeters(beforeDrive, heroTaxi) > 8);

  exitVehicle(player, vehicles);
  assert.equal(player.vehicleId, null);
  assert.equal(heroTaxi.occupiedBy, 'none');
});

test('physics: police escape clears wanted stars and awards bonus cash', () => {
  const player = createInitialPlayer();
  player.wantedLevel = 2;
  player.cash = 250;

  // Move all police far away (> 200m)
  const vehicles = createInitialVehicles().map((v) =>
    v.kind === 'police' ? { ...v, lat: 6.101, lng: -75.644 } : v
  );
  const peds = createInitialPedestrians().map((p) =>
    p.role === 'police' ? { ...p, lat: 6.101, lng: -75.644 } : p
  );

  let escaped = false;
  for (let i = 0; i < 120; i++) {
    const res = stepPolicePursuitAndEscape(player, vehicles, peds, 0.1);
    if (res.escaped) {
      escaped = true;
      break;
    }
  }
  assert.equal(escaped, true);
  assert.equal(player.wantedLevel, 0);
  assert.equal(player.cash, 350);
});

test('missions: activates nearest mission and awards cash on reaching target', () => {
  const player = createInitialPlayer();
  const missions = buildMissionsFromAnchors(CALDAS_OFFLINE_PLACES);
  assert.ok(missions.length >= 5);

  const first = missions[0];
  player.lat = first.pickupLat;
  player.lng = first.pickupLng;
  const near = findNearestAvailableMission(player, missions);
  assert.equal(near?.id, first.id);

  const route = findShortestRoadPath(player, {
    lat: first.targetLat,
    lng: first.targetLng,
  });
  activateMission(first, missions, route);
  assert.equal(first.status, 'active');

  player.lat = first.targetLat;
  player.lng = first.targetLng;
  const result = stepActiveMission(missions, player, 0.1);
  assert.equal(result.completedMission?.id, first.id);
  assert.equal(first.status, 'completed');
  assert.equal(player.cash, 250 + first.rewardCash);
});

test('weather: cycles states, transitions smoothly, and triggers thunder in storm', () => {
  let weather = createInitialWeather();
  assert.equal(weather.current, 'clear');

  weather = cycleWeather(weather);
  assert.equal(weather.next, 'rain');
  for (let i = 0; i < 60; i++) {
    stepWeather(weather, 0.1);
  }
  assert.equal(weather.current, 'rain');
  const rainMods = getWeatherModifiers(weather);
  assert.equal(rainMods.headlightsOn, true);
  assert.ok(rainMods.gripMultiplier < 1);

  weather = cycleWeather(weather);
  assert.equal(weather.next, 'storm');
  weather.nextLightningDelay = 0.05;
  const stormStep = stepWeather(weather, 0.1);
  assert.equal(stormStep.thunderTriggered, true);
});

test('camera: high-speed driving stays smooth without backward snap pulses under erratic frame times', () => {
  const cam = createChaseCameraState(0);
  const frameDeltas = [0.016, 0.016, 0.048, 0.016, 0.033, 0.016, 0.05, 0.016, 0.016, 0.042];
  let x = 0;
  let prevDist = 0;

  // Warm up camera at cruising speed 40 m/s (144 km/h)
  for (let i = 0; i < 60; i++) {
    x += 40 * 0.016;
    const out = stepChaseCamera(cam, {
      targetX: x,
      targetY: 0,
      targetZ: 0,
      heading: 0,
      speed: 40,
      lateralSpeed: 0,
      inVehicle: true,
      isMoto: false,
      preset: 'chase',
      userOrbitOffset: 0,
      cameraPitch: 0.24,
      draggingLook: false,
      trauma: 0,
      timeSec: i * 0.016,
      dt: 0.016,
      groundHeightFn: () => 0,
    });
    prevDist = Math.hypot(x - out.camX, out.camZ);
  }

  // Now inject erratic 16ms..50ms frame spikes while travelling 40 m/s
  for (let i = 0; i < frameDeltas.length; i++) {
    const dt = frameDeltas[i];
    x += 40 * dt;
    const out = stepChaseCamera(cam, {
      targetX: x,
      targetY: 0,
      targetZ: 0,
      heading: 0,
      speed: 40,
      lateralSpeed: 0,
      inVehicle: true,
      isMoto: false,
      preset: 'chase',
      userOrbitOffset: 0,
      cameraPitch: 0.24,
      draggingLook: false,
      trauma: 0,
      timeSec: 1 + i * 0.03,
      dt,
      groundHeightFn: () => 0,
    });
    const dist = Math.hypot(x - out.camX, out.camZ);
    assert.ok(
      Math.abs(dist - prevDist) < 0.08,
      `Camera distance pulsed by ${Math.abs(dist - prevDist).toFixed(3)}m on erratic dt=${dt}`
    );
    prevDist = dist;
  }
});
