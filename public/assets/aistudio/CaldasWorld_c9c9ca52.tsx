import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GameAudio } from '../game/audio';
import {
  CALDAS_CENTER,
  CALDAS_ROAD_NODES,
  CALDAS_URBAN_BOUNDS,
  elevationMetersAtXZ,
  findNearestRoadNode,
  findShortestRoadPath,
  getSectorName,
  getTerrainSlopeXZ,
  groundHeightAtXZ,
  haversineMeters,
  latLngToMetersXZ,
  metersXZToLatLng,
} from '../game/geo';
import {
  activateMission,
  buildMissionsFromAnchors,
  consumeRouteProgress,
  findNearestAvailableMission,
  stepActiveMission,
} from '../game/missions';
import {
  exitVehicle,
  findNearestStealableVehicle,
  hijackVehicle,
  normalizeAngle,
  resolveCollisions,
  stepPedestrians,
  stepPlayerOnFoot,
  stepPolicePursuitAndEscape,
  stepTrafficAI,
  stepVehiclePhysics,
  stepWantedDecay,
} from '../game/physics';
import { renderRadarMinimap } from '../game/renderer';
import type {
  CaldasPlace,
  CameraPreset,
  CustomWaypoint,
  GamePhase,
  HudSnapshot,
  InputSnapshot,
  LatLng,
  Pedestrian,
  PlayerState,
  SideMission,
  Vehicle,
  VehicleBannerInfo,
  WeatherState,
  ZoneBannerInfo,
} from '../game/types';
import { createInitialWeather, cycleWeather, getWeatherModifiers, stepWeather, WEATHER_LABELS } from '../game/weather';
import { createInitialPedestrians, createInitialPlayer, createInitialVehicles, VEHICLE_SPECS } from '../game/worldInit';
import {
  createCharacterGroup,
  createVehicleGroup,
  updateVehicleDamageVisuals,
  type CharacterRig,
  type VehicleRig,
} from '../game3d/models3d';
import { ParticlePool3D } from '../game3d/particles3d';
import { createWeather3DRig } from '../game3d/weather3d';
import { createCaldasWorldProps3D, type WorldProps3D } from '../game3d/worldProps3d';
import { GameHud } from './GameHud';
import { MapPickerModal } from './MapPickerModal';
import { StatusModal } from './StatusModal';
import { TitleOverlay } from './TitleOverlay';

interface CaldasWorldProps {
  quotaExceeded: boolean;
}

const CAMERA_SEQUENCE: CameraPreset[] = ['chase', 'far', 'hood'];

const CAMERA_LABELS: Record<CameraPreset, string> = {
  chase: 'Tercera persona',
  far: 'Cámara amplia',
  hood: 'Capó / Cerca',
};

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  hp: 100,
  maxHp: 100,
  stamina: 100,
  cash: 250,
  wantedLevel: 0,
  wantedEscaping: false,
  wantedEvadeProgress: 0,
  bustedProgress: 0,
  speedKmh: 0,
  inVehicle: false,
  vehicleName: '',
  vehicleHp: 0,
  vehicleMaxHp: 0,
  nearbyVehicleName: null,
  nearbyMissionTitle: null,
  activeMission: null,
  customWaypoint: null,
  availableMissionsCount: 5,
  completedMissionsCount: 0,
  stolenVehiclesCount: 0,
  weather: 'clear',
  weatherLabel: WEATHER_LABELS.clear,
  sectorName: 'Parque Principal · Centro',
  altitudeM: 1753,
  mapType: 'hybrid',
  cameraMode: 'chase',
  muted: false,
  placesLoadedCount: 0,
  elapsedSec: 0,
  endReason: null,
  toastText: null,
  vehicleBanner: null,
  zoneBanner: null,
};

export const CaldasWorld: React.FC<CaldasWorldProps> = ({ quotaExceeded }) => {
  const placesLib = useMapsLibrary('places');
  const routesLib = useMapsLibrary('routes');

  const mountRef = useRef<HTMLDivElement | null>(null);
  const radarCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Pooled 60fps DOM elements for BOTW-style floating NPC speech bubbles
  const speechBubbleRefs = useRef<Array<HTMLDivElement | null>>([null, null, null, null]);
  const speechTextRefs = useRef<Array<HTMLSpanElement | null>>([null, null, null, null]);
  const speechRoleRefs = useRef<Array<HTMLSpanElement | null>>([null, null, null, null]);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [missionBoardOpen, setMissionBoardOpen] = useState(false);
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [missionsUi, setMissionsUi] = useState<SideMission[]>(() => buildMissionsFromAnchors([]));
  const [customWaypointUi, setCustomWaypointUi] = useState<CustomWaypoint | null>(null);

  const mapModalOpenRef = useRef(false);
  mapModalOpenRef.current = mapModalOpen;

  // Mutable 60fps simulation refs (never recreate WebGL scene on React re-renders)
  const phaseRef = useRef<GamePhase>('title');
  const cameraPresetRef = useRef<CameraPreset>('chase');
  const cameraYawRef = useRef<number>(-Math.PI / 2);
  const userOrbitOffsetRef = useRef<number>(0);
  const cameraPitchRef = useRef<number>(0.24);
  const draggingLookRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  const playerRef = useRef<PlayerState>(createInitialPlayer());
  const vehiclesRef = useRef<Vehicle[]>(createInitialVehicles());
  const pedestriansRef = useRef<Pedestrian[]>(createInitialPedestrians());
  const missionsRef = useRef<SideMission[]>(buildMissionsFromAnchors([]));
  const customWaypointRef = useRef<CustomWaypoint | null>(null);
  const placesRef = useRef<CaldasPlace[]>([]);
  const weatherRef = useRef<WeatherState>(createInitialWeather());
  const audioRef = useRef<GameAudio>(new GameAudio());

  const worldPropsRef = useRef<WorldProps3D | null>(null);
  const maxAnisotropyRef = useRef<number>(4);
  const particles3dRef = useRef<ParticlePool3D | null>(null);

  const hitstopTimerRef = useRef<number>(0);
  const traumaRef = useRef<number>(0);
  const elapsedSecRef = useRef<number>(0);
  const stolenCountRef = useRef<number>(0);
  const completedCountRef = useRef<number>(0);
  const endReasonRef = useRef<'wasted' | 'busted' | null>(null);
  const toastRef = useRef<{ text: string; timer: number } | null>(null);
  const vehicleBannerRef = useRef<{ info: VehicleBannerInfo; timer: number } | null>(null);
  const zoneBannerRef = useRef<{ info: ZoneBannerInfo; timer: number } | null>(null);
  const lastSectorRef = useRef<string>(getSectorName(CALDAS_CENTER.lat, CALDAS_CENTER.lng));
  const nextPoliceSpawnIdRef = useRef<number>(1);

  // Input refs
  const keysHeldRef = useRef<Record<string, boolean>>({});
  const touchHeldRef = useRef<Record<string, boolean>>({});
  const justPressedRef = useRef<{
    interact: boolean;
    honk: boolean;
    mission: boolean;
  }>({ interact: false, honk: false, mission: false });

  // Google APIs refs
  const placesFetchedRef = useRef<boolean>(false);
  const routeCacheRef = useRef<Record<string, LatLng[]>>({});
  const routesLibRef = useRef(routesLib);
  routesLibRef.current = routesLib;
  const quotaRef = useRef<boolean>(quotaExceeded);
  quotaRef.current = quotaExceeded;

  const showToast = useCallback((text: string, duration = 2.6) => {
    toastRef.current = { text, timer: duration };
  }, []);

  const syncBodyState = useCallback((nextPhase: GamePhase) => {
    document.body.dataset.state = nextPhase;
  }, []);

  const resetWorld = useCallback(
    (targetPhase: GamePhase) => {
      playerRef.current = createInitialPlayer();
      vehiclesRef.current = createInitialVehicles();
      pedestriansRef.current = createInitialPedestrians();
      missionsRef.current = buildMissionsFromAnchors(placesRef.current);
      setMissionsUi([...missionsRef.current]);
      customWaypointRef.current = null;
      setCustomWaypointUi(null);
      weatherRef.current = createInitialWeather();
      particles3dRef.current?.reset();
      cameraYawRef.current = playerRef.current.heading;
      userOrbitOffsetRef.current = 0;
      cameraPitchRef.current = 0.24;
      hitstopTimerRef.current = 0;
      traumaRef.current = 0;
      elapsedSecRef.current = 0;
      stolenCountRef.current = 0;
      completedCountRef.current = 0;
      endReasonRef.current = null;
      toastRef.current = null;
      vehicleBannerRef.current = null;
      zoneBannerRef.current = null;
      lastSectorRef.current = getSectorName(playerRef.current.lat, playerRef.current.lng);
      keysHeldRef.current = {};
      touchHeldRef.current = {};
      justPressedRef.current = { interact: false, honk: false, mission: false };
      phaseRef.current = targetPhase;
      syncBodyState(targetPhase);
      setHud((prev) => ({
        ...prev,
        phase: targetPhase,
        hp: 100,
        cash: 250,
        wantedLevel: 0,
        wantedEscaping: false,
        wantedEvadeProgress: 0,
        bustedProgress: 0,
        inVehicle: false,
        speedKmh: 0,
        activeMission: null,
        customWaypoint: null,
        vehicleBanner: null,
        zoneBanner: null,
        endReason: null,
      }));
      setMissionBoardOpen(false);
      setMapModalOpen(false);
    },
    [syncBodyState]
  );

  const startGame = useCallback(
    (fromGesture = true) => {
      if (fromGesture) {
        audioRef.current.unlock();
      }
      if (phaseRef.current === 'gameover') {
        resetWorld('playing');
      } else {
        cameraYawRef.current = playerRef.current.heading;
        userOrbitOffsetRef.current = 0;
        keysHeldRef.current = {};
        touchHeldRef.current = {};
        phaseRef.current = 'playing';
        syncBodyState('playing');
        setHud((prev) => ({ ...prev, phase: 'playing' }));
        showToast('Bienvenido a Caldas 3D · Usa [G] para abrir el mapa GPS', 3.4);
      }
    },
    [resetWorld, showToast, syncBodyState]
  );

  const togglePause = useCallback(() => {
    if (phaseRef.current === 'playing') {
      phaseRef.current = 'paused';
      syncBodyState('paused');
      setHud((prev) => ({ ...prev, phase: 'paused' }));
      audioRef.current.silenceLoops();
      keysHeldRef.current = {};
      touchHeldRef.current = {};
      setMissionBoardOpen(false);
      setMapModalOpen(false);
    } else if (phaseRef.current === 'paused') {
      phaseRef.current = 'playing';
      syncBodyState('playing');
      setHud((prev) => ({ ...prev, phase: 'playing' }));
      keysHeldRef.current = {};
      touchHeldRef.current = {};
    }
  }, [syncBodyState]);

  const handleCycleWeather = useCallback(() => {
    weatherRef.current = cycleWeather(weatherRef.current);
    showToast(`Clima: ${WEATHER_LABELS[weatherRef.current.next]}`, 2.2);
  }, [showToast]);

  const handleCycleCamera = useCallback(() => {
    const idx = CAMERA_SEQUENCE.indexOf(cameraPresetRef.current);
    const next = CAMERA_SEQUENCE[(idx + 1) % CAMERA_SEQUENCE.length];
    cameraPresetRef.current = next;
    showToast(`Cámara: ${CAMERA_LABELS[next]}`, 1.8);
  }, [showToast]);

  const handleToggleMute = useCallback(() => {
    audioRef.current.toggleMute();
  }, []);

  const handleOpenMap = useCallback(() => {
    keysHeldRef.current = {};
    touchHeldRef.current = {};
    draggingLookRef.current.active = false;
    setMissionBoardOpen(false);
    setMapModalOpen(true);
  }, []);

  const handleClearWaypoint = useCallback(() => {
    customWaypointRef.current = null;
    setCustomWaypointUi(null);
    showToast('Destino GPS cancelado', 1.8);
  }, [showToast]);

  const handleSelectCustomDestination = useCallback(
    (dest: LatLng, label: string) => {
      const origin = { lat: playerRef.current.lat, lng: playerRef.current.lng };
      const fallbackPath = findShortestRoadPath(origin, dest);
      const wp: CustomWaypoint = {
        lat: dest.lat,
        lng: dest.lng,
        label,
        routePath: fallbackPath,
      };
      customWaypointRef.current = wp;
      setCustomWaypointUi({ ...wp });
      audioRef.current.playMissionChime(false);
      showToast(`Ruta GPS trazada: ${label}`, 2.6);

      const rLib = routesLibRef.current;
      if (rLib && !quotaRef.current) {
        void rLib.Route.computeRoutes({
          origin,
          destination: dest,
          travelMode: 'DRIVING',
          fields: ['path'],
        })
          .then(
            (res: {
              routes?: Array<{ path?: Array<{ lat: () => number; lng: () => number }> }>;
            }) => {
              const routePath = res.routes?.[0]?.path;
              if (routePath && routePath.length >= 2 && customWaypointRef.current) {
                const pts = routePath.map((ll: { lat: () => number; lng: () => number }) => ({
                  lat: ll.lat(),
                  lng: ll.lng(),
                }));
                customWaypointRef.current.routePath = consumeRouteProgress(pts, playerRef.current);
                setCustomWaypointUi({ ...customWaypointRef.current });
              }
            }
          )
          .catch(() => {
            // Keep Caldas OSM shortest path fallback active
          });
      }
    },
    [showToast]
  );

  const startMissionWithRoute = useCallback(
    (missionId: string) => {
      const targetMission = missionsRef.current.find((m) => m.id === missionId);
      if (!targetMission || targetMission.status === 'completed') return;

      const fallbackPath = findShortestRoadPath(
        { lat: playerRef.current.lat, lng: playerRef.current.lng },
        { lat: targetMission.targetLat, lng: targetMission.targetLng }
      );
      activateMission(targetMission, missionsRef.current, fallbackPath);
      setMissionsUi([...missionsRef.current]);
      setMissionBoardOpen(false);
      audioRef.current.playMissionChime(false);
      showToast(`Misión activa: ${targetMission.title}`, 2.8);

      const key = `${targetMission.pickupLat.toFixed(5)},${targetMission.pickupLng.toFixed(5)}->${targetMission.targetLat.toFixed(5)},${targetMission.targetLng.toFixed(5)}`;
      const cached = routeCacheRef.current[key];
      if (cached) {
        targetMission.routePath = cached;
        return;
      }

      const rLib = routesLibRef.current;
      if (rLib && !quotaRef.current) {
        void rLib.Route.computeRoutes({
          origin: { lat: playerRef.current.lat, lng: playerRef.current.lng },
          destination: { lat: targetMission.targetLat, lng: targetMission.targetLng },
          travelMode: 'DRIVING',
          fields: ['path'],
        })
          .then(
            (res: {
              routes?: Array<{ path?: Array<{ lat: () => number; lng: () => number }> }>;
            }) => {
              const routePath = res.routes?.[0]?.path;
              if (routePath && routePath.length >= 2) {
                const pts = routePath.map((ll: { lat: () => number; lng: () => number }) => ({
                  lat: ll.lat(),
                  lng: ll.lng(),
                }));
                routeCacheRef.current[key] = pts;
                if (targetMission.status === 'active') {
                  targetMission.routePath = pts;
                }
              }
            }
          )
          .catch(() => {
            routeCacheRef.current[key] = fallbackPath;
          });
      }
    },
    [showToast]
  );

  // ?autostart=1 support
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      startGame(false);
    } else {
      syncBodyState('title');
    }
  }, [startGame, syncBodyState]);

  // One-time Google Places API (New) lookup for real landmarks in Caldas, Antioquia
  useEffect(() => {
    if (!placesLib || placesFetchedRef.current || quotaExceeded) return;
    placesFetchedRef.current = true;

    void placesLib.Place.searchNearby({
      fields: ['id', 'displayName', 'location', 'formattedAddress', 'types'],
      locationRestriction: {
        center: CALDAS_CENTER,
        radius: 1900,
      },
      maxResultCount: 14,
    })
      .then(
        (response: {
          places?: Array<{
            id: string;
            displayName?: string | null;
            location?: { lat: () => number; lng: () => number } | null;
            formattedAddress?: string | null;
            types?: string[];
          }>;
        }) => {
          const rawPlaces = response.places ?? [];
          const parsed: CaldasPlace[] = [];
          for (const p of rawPlaces) {
            if (!p.location || !p.displayName) continue;
            const lat = p.location.lat();
            const lng = p.location.lng();
            if (
              lat <= CALDAS_URBAN_BOUNDS.north &&
              lat >= CALDAS_URBAN_BOUNDS.south &&
              lng >= CALDAS_URBAN_BOUNDS.west &&
              lng <= CALDAS_URBAN_BOUNDS.east
            ) {
              parsed.push({
                id: p.id,
                name: p.displayName,
                lat,
                lng,
                address: p.formattedAddress ?? 'Caldas, Antioquia',
                category: p.types?.[0] ?? 'place',
              });
            }
          }

          if (parsed.length >= 4) {
            placesRef.current = parsed;
            const hasActiveOrDone = missionsRef.current.some((m) => m.status !== 'available');
            if (!hasActiveOrDone) {
              missionsRef.current = buildMissionsFromAnchors(parsed);
              setMissionsUi([...missionsRef.current]);
            }
          }
        }
      )
      .catch(() => {
        // Latch placesFetchedRef = true; Caldas road graph fallback anchors remain active
      });
  }, [placesLib, quotaExceeded]);

  // Unified keyboard listeners
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      audioRef.current.unlock();
      const code = e.code;

      if (phaseRef.current === 'title') {
        if (code === 'Enter' || code === 'Space') {
          e.preventDefault();
          startGame();
        }
        return;
      }

      if (mapModalOpenRef.current) {
        if (code === 'Escape' || code === 'KeyG') {
          e.preventDefault();
          setMapModalOpen(false);
        }
        return;
      }

      if (code === 'Escape' || code === 'KeyP') {
        e.preventDefault();
        togglePause();
        return;
      }

      if (phaseRef.current !== 'playing') {
        if (phaseRef.current === 'gameover' && (code === 'Enter' || code === 'Space')) {
          e.preventDefault();
          resetWorld('playing');
        }
        return;
      }

      if (code === 'KeyG' && !e.repeat) {
        e.preventDefault();
        handleOpenMap();
        return;
      } else if (code === 'KeyF' && !e.repeat) {
        justPressedRef.current.interact = true;
      } else if (code === 'KeyH' && !e.repeat) {
        justPressedRef.current.honk = true;
      } else if (code === 'KeyE' && !e.repeat) {
        justPressedRef.current.mission = true;
      } else if (code === 'KeyC' && !e.repeat) {
        handleCycleWeather();
      } else if (code === 'KeyV' && !e.repeat) {
        handleCycleCamera();
      } else if (code === 'KeyM' && !e.repeat) {
        handleToggleMute();
      } else if (code === 'KeyR' && !e.repeat) {
        resetWorld('playing');
      } else if (code === 'Tab') {
        e.preventDefault();
        setMissionBoardOpen((prev) => !prev);
      }

      keysHeldRef.current[code] = true;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysHeldRef.current[e.code] = false;
    };

    const clearInputs = () => {
      keysHeldRef.current = {};
      touchHeldRef.current = {};
      draggingLookRef.current.active = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputs);
    document.addEventListener('visibilitychange', clearInputs);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputs);
      document.removeEventListener('visibilitychange', clearInputs);
    };
  }, [handleCycleCamera, handleCycleWeather, handleOpenMap, handleToggleMute, resetWorld, startGame, togglePause]);

  // Isolated Three.js WebGL 3D Third-Person Game Loop
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    // Software WebGL guard (costs/shadows only; never changes scene objects or logic)
    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute('data-testid', 'game-canvas');
    mount.appendChild(renderer.domElement);

    maxAnisotropyRef.current = renderer.capabilities.getMaxAnisotropy();

    const scene = new THREE.Scene();

    // Mandatory studio environment map for PBR reflections
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      58,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.3,
      3600
    );
    camera.position.set(0, 14, 28);

    const weatherRig = createWeather3DRig(scene, isSoftwareGl);
    const worldProps = createCaldasWorldProps3D(scene, maxAnisotropyRef.current);
    worldPropsRef.current = worldProps;

    const particles3d = new ParticlePool3D(scene, 280);
    particles3dRef.current = particles3d;

    // 3D Player Character Rig
    const playerRig = createCharacterGroup({
      shirtColor: '#10b981',
      hairColor: '#111827',
      isPlayer: true,
    });
    scene.add(playerRig.root);

    // 3D Vehicle & Pedestrian Rig Pools
    const vehicleRigs = new Map<string, VehicleRig>();
    const pedRigs = new Map<string, CharacterRig>();

    const syncEntitiesToScene = (dt: number, timeSec: number, nightAmount: number, headlightsOn: boolean) => {
      const vehicles = vehiclesRef.current;
      const peds = pedestriansRef.current;
      const player = playerRef.current;

      // Vehicles
      const activeVehIds = new Set<string>();
      for (const v of vehicles) {
        activeVehIds.add(v.id);
        let rig = vehicleRigs.get(v.id);
        if (!rig) {
          rig = createVehicleGroup(v, isSoftwareGl);
          vehicleRigs.set(v.id, rig);
          scene.add(rig.root);
        }

        const xz = latLngToMetersXZ(v.lat, v.lng);
        const gy = groundHeightAtXZ(xz.x, xz.z);
        rig.root.position.set(xz.x, gy, xz.z);
        rig.root.rotation.y = -v.heading;

        // Spin wheels & steer front axle visually
        const spinDelta = (v.speed * dt) / rig.wheelRadius;
        for (const w of rig.wheels) {
          w.rotation.z -= spinDelta;
        }
        for (const piv of rig.frontSteerPivots) {
          piv.rotation.y = THREE.MathUtils.damp(piv.rotation.y, -v.steerAngle, 14, dt);
        }

        // Terrain slope pitch + acceleration squat/dive + drift cornering lean
        const slope = getTerrainSlopeXZ(xz.x, xz.z, v.heading);
        const targetPitchZ = THREE.MathUtils.clamp(slope.pitch + v.pitchImpulse, -0.32, 0.32);
        const targetRollX = THREE.MathUtils.clamp(slope.roll + v.lateralSpeed * 0.032, -0.24, 0.24);
        rig.chassisPivot.rotation.z = THREE.MathUtils.damp(rig.chassisPivot.rotation.z, targetPitchZ, 10, dt);
        rig.chassisPivot.rotation.x = THREE.MathUtils.damp(rig.chassisPivot.rotation.x, targetRollX, 10, dt);

        // Visual damage deformation, paint charring, cracked glass & hood smoke
        updateVehicleDamageVisuals(rig, v);
        if (v.hp > 0 && v.hp < v.maxHp * 0.55 && phaseRef.current === 'playing') {
          v.smokeTimer -= dt;
          if (v.smokeTimer <= 0) {
            v.smokeTimer = v.hp < v.maxHp * 0.25 ? 0.07 : 0.16;
            const hoodX = xz.x + Math.cos(v.heading) * (v.lengthM * 0.34);
            const hoodZ = xz.z + Math.sin(v.heading) * (v.lengthM * 0.34);
            const hoodLL = metersXZToLatLng(hoodX, hoodZ);
            particles3d.spawn(
              hoodLL.lat,
              hoodLL.lng,
              (Math.random() - 0.5) * 1.4,
              (Math.random() - 0.5) * 1.4,
              0.9,
              3.2,
              v.hp < v.maxHp * 0.25 ? '#27272a' : '#71717a',
              'smoke'
            );
          }
        }

        // Headlights & sirens
        const lightsActive = headlightsOn || v.occupiedBy === 'player' || v.sirenOn;
        rig.headlightLenses.emissiveIntensity = lightsActive ? 2.4 : 0.3;
        for (const beam of rig.headlightBeams) {
          beam.visible = lightsActive && (nightAmount > 0.25 || headlightsOn);
        }
        if (rig.sirenRedMat && rig.sirenBlueMat) {
          if (v.sirenOn) {
            const flip = Math.sin(timeSec * 14) > 0;
            rig.sirenRedMat.emissiveIntensity = flip ? 4.4 : 0.2;
            rig.sirenBlueMat.emissiveIntensity = flip ? 0.2 : 4.4;
          } else {
            rig.sirenRedMat.emissiveIntensity = 0.2;
            rig.sirenBlueMat.emissiveIntensity = 0.2;
          }
        }

        // Hit flash
        rig.bodyMat.emissive.set(v.hitFlash > 0 ? '#ffffff' : v.hp <= 0 ? '#3f3f46' : '#000000');
        rig.bodyMat.emissiveIntensity = v.hitFlash > 0 ? 0.65 : 0;
      }

      for (const [id, rig] of vehicleRigs) {
        if (!activeVehIds.has(id)) {
          scene.remove(rig.root);
          vehicleRigs.delete(id);
        }
      }

      // Pedestrians
      const activePedIds = new Set<string>();
      for (const ped of peds) {
        activePedIds.add(ped.id);
        let rig = pedRigs.get(ped.id);
        if (!rig) {
          rig = createCharacterGroup({
            shirtColor: ped.shirtColor,
            hairColor: ped.hairColor,
            isPolice: ped.role === 'police',
          });
          pedRigs.set(ped.id, rig);
          scene.add(rig.root);
        }

        const xz = latLngToMetersXZ(ped.lat, ped.lng);
        const gy = groundHeightAtXZ(xz.x, xz.z);
        rig.root.position.set(xz.x, gy, xz.z);
        rig.root.rotation.y = -ped.heading;

        if (ped.state === 'ko') {
          rig.bodyPivot.rotation.z = -Math.PI / 2;
          rig.bodyPivot.position.y = 0.24;
          rig.legL.rotation.z = 0;
          rig.legR.rotation.z = 0;
          rig.armL.rotation.z = 0;
          rig.armR.rotation.z = 0;
        } else {
          rig.bodyPivot.rotation.z = 0;
          const amp = ped.state === 'flee' ? 0.72 : 0.45;
          const s = Math.sin(ped.walkPhase);
          rig.legL.rotation.z = s * amp;
          rig.legR.rotation.z = -s * amp;
          rig.armL.rotation.z = -s * amp * 0.85;
          rig.armR.rotation.z = s * amp * 0.85;
          rig.bodyPivot.position.y = Math.abs(s) * 0.05;
        }

        rig.shirtMat.emissive.set(ped.hitFlash > 0 ? '#ffffff' : '#000000');
        rig.shirtMat.emissiveIntensity = ped.hitFlash > 0 ? 0.75 : 0;
      }

      for (const [id, rig] of pedRigs) {
        if (!activePedIds.has(id)) {
          scene.remove(rig.root);
          pedRigs.delete(id);
        }
      }

      // Player Character (hidden when seated inside a vehicle)
      playerRig.root.visible = player.vehicleId === null;
      if (playerRig.root.visible) {
        const pxz = latLngToMetersXZ(player.lat, player.lng);
        const pgy = groundHeightAtXZ(pxz.x, pxz.z);
        playerRig.root.position.set(pxz.x, pgy, pxz.z);
        playerRig.root.rotation.y = -player.heading;

        const movingRatio = Math.min(1, player.speed / 6.5);
        const s = Math.sin(player.walkPhase);
        playerRig.legL.rotation.z = s * 0.65 * movingRatio;
        playerRig.legR.rotation.z = -s * 0.65 * movingRatio;
        playerRig.armL.rotation.z = -s * 0.58 * movingRatio;
        playerRig.armR.rotation.z = s * 0.58 * movingRatio;
        playerRig.bodyPivot.position.y = Math.abs(s) * 0.07 * movingRatio;
        playerRig.shirtMat.emissive.set(player.hitFlash > 0 ? '#ef4444' : '#000000');
        playerRig.shirtMat.emissiveIntensity = player.hitFlash > 0 ? 0.8 : 0;
      }
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Mouse / Touch drag to orbit 3rd-person camera around player/vehicle
    const canvasEl = renderer.domElement;
    const onPointerDown = (e: PointerEvent) => {
      if (phaseRef.current !== 'playing' || mapModalOpenRef.current) return;
      draggingLookRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!draggingLookRef.current.active) return;
      const dx = e.clientX - draggingLookRef.current.lastX;
      const dy = e.clientY - draggingLookRef.current.lastY;
      draggingLookRef.current.lastX = e.clientX;
      draggingLookRef.current.lastY = e.clientY;
      userOrbitOffsetRef.current = normalizeAngle(userOrbitOffsetRef.current + dx * 0.0055);
      cameraPitchRef.current = THREE.MathUtils.clamp(cameraPitchRef.current + dy * 0.003, 0.05, 0.72);
    };
    const onPointerUp = () => {
      draggingLookRef.current.active = false;
    };

    canvasEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      const w = window.innerWidth;
      const h = Math.max(1, window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // Pre-allocated zero-GC vectors
    const _camDesired = new THREE.Vector3();
    const _lookTarget = new THREE.Vector3();
    const _targetWorld = new THREE.Vector3();
    const _projVec = new THREE.Vector3();
    const _camFwd = new THREE.Vector3();
    const _pedDir = new THREE.Vector3();

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let hudSyncAcc = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
      const timeSec = now / 1000;

      const phase = phaseRef.current;
      const player = playerRef.current;
      const vehicles = vehiclesRef.current;
      const peds = pedestriansRef.current;
      const missions = missionsRef.current;
      const weather = weatherRef.current;

      const interactEdge = justPressedRef.current.interact;
      const honkEdge = justPressedRef.current.honk;
      const missionEdge = justPressedRef.current.mission;
      justPressedRef.current.interact = false;
      justPressedRef.current.honk = false;
      justPressedRef.current.mission = false;

      if (toastRef.current) {
        toastRef.current.timer -= dt;
        if (toastRef.current.timer <= 0) toastRef.current = null;
      }
      if (vehicleBannerRef.current) {
        vehicleBannerRef.current.timer -= dt;
        if (vehicleBannerRef.current.timer <= 0) vehicleBannerRef.current = null;
      }
      if (zoneBannerRef.current) {
        zoneBannerRef.current.timer -= dt;
        if (zoneBannerRef.current.timer <= 0) zoneBannerRef.current = null;
      }
      if (traumaRef.current > 0) {
        traumaRef.current = Math.max(0, traumaRef.current - dt * 2.2);
      }

      const wMods = getWeatherModifiers(weather);

      if (phase === 'title') {
        stepTrafficAI(vehicles, player, 1.0, dt * 0.85);
        stepPedestrians(peds, player, vehicles, dt * 0.85);
        const orbitAngle = timeSec * 0.16;
        const rad = 74;
        _targetWorld.set(0, 4, 0);
        _camDesired.set(Math.cos(orbitAngle) * rad, 26, Math.sin(orbitAngle) * rad);
        camera.position.lerp(_camDesired, Math.min(1, dt * 3));
        camera.lookAt(0, 3, 0);
      } else if (phase === 'playing') {
        const modalPaused = mapModalOpenRef.current;
        if (!modalPaused) {
          elapsedSecRef.current += dt;
        }

        let simDt = modalPaused ? 0 : dt;
        if (hitstopTimerRef.current > 0 && !modalPaused) {
          hitstopTimerRef.current = Math.max(0, hitstopTimerRef.current - dt);
          simDt = 0;
        }

        if (simDt > 0) {
          const keys = keysHeldRef.current;
          const touch = touchHeldRef.current;
          const input: InputSnapshot = {
            up: Boolean(keys['KeyW'] || keys['ArrowUp'] || touch.up),
            down: Boolean(keys['KeyS'] || keys['ArrowDown'] || touch.down),
            left: Boolean(keys['KeyA'] || keys['ArrowLeft'] || touch.left),
            right: Boolean(keys['KeyD'] || keys['ArrowRight'] || touch.right),
            sprintOrBrake: Boolean(keys['Space'] || keys['ShiftLeft'] || touch.sprintOrBrake),
            interactJustPressed: interactEdge,
            honkJustPressed: honkEdge,
            missionJustPressed: missionEdge,
          };

          const weatherRes = stepWeather(weather, simDt);
          if (weatherRes.thunderTriggered) {
            audioRef.current.playThunder();
            traumaRef.current = Math.max(traumaRef.current, 0.3);
          }

          if (input.interactJustPressed) {
            if (player.vehicleId) {
              exitVehicle(player, vehicles);
              vehicleBannerRef.current = null;
              audioRef.current.playHijack();
            } else {
              const targetVeh = findNearestStealableVehicle(player.lat, player.lng, vehicles);
              if (targetVeh) {
                const ok = hijackVehicle(player, targetVeh, peds, {
                  onHijack: (v, hadDriver) => {
                    stolenCountRef.current += 1;
                    audioRef.current.playHijack();
                    vehicleBannerRef.current = {
                      info: {
                        name: v.name,
                        kind: v.kind,
                        color: v.color,
                        accentColor: v.accentColor,
                        maxSpeedKmh: Math.round(v.maxSpeed * 3.6),
                      },
                      timer: 3.2,
                    };
                    showToast(
                      hadDriver ? `¡Vehículo robado! ${v.name}` : `Conduciendo ${v.name}`,
                      2.0
                    );
                  },
                });
                if (!ok) showToast('Vehículo inutilizado', 1.6);
              }
            }
          }

          if (input.missionJustPressed) {
            const nearM = findNearestAvailableMission(player, missions);
            if (nearM) {
              startMissionWithRoute(nearM.id);
            }
          }

          const playerVeh = player.vehicleId
            ? vehicles.find((v) => v.id === player.vehicleId) ?? null
            : null;

          if (playerVeh) {
            const throttle = (input.up ? 1 : 0) - (input.down ? 1 : 0);
            const steer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
            stepVehiclePhysics(
              playerVeh,
              throttle,
              steer,
              input.sprintOrBrake,
              wMods.gripMultiplier,
              simDt,
              CALDAS_URBAN_BOUNDS,
              (skLat: number, skLng: number) => {
                particles3d.spawn(skLat, skLng, 0, 0, 1.6, 2.2, '#0f172a', 'skid');
              },
              (cLat: number, cLng: number, sev: number) => {
                hitstopTimerRef.current = 0.04;
                traumaRef.current = Math.min(1, traumaRef.current + 0.3 + sev * 0.45);
                particles3d.spawnBurst(cLat, cLng, 14, 7.5, '#fbbf24', 'spark', 3.2);
                audioRef.current.playCrash(sev);
              }
            );
            player.lat = playerVeh.lat;
            player.lng = playerVeh.lng;
            player.heading = playerVeh.heading;
            player.speed = Math.abs(playerVeh.speed);

            if (input.honkJustPressed) audioRef.current.playHorn();

            if (playerVeh.hp <= 0) {
              particles3d.spawnBurst(playerVeh.lat, playerVeh.lng, 22, 10, '#f97316', 'spark', 4);
              exitVehicle(player, vehicles);
              vehicleBannerRef.current = null;
              player.hp = Math.max(0, player.hp - 22);
              audioRef.current.playCrash(1.0);
              traumaRef.current = 0.85;
            }
          } else {
            const activeCamYaw = normalizeAngle(cameraYawRef.current + userOrbitOffsetRef.current);
            stepPlayerOnFoot(player, input, simDt, CALDAS_URBAN_BOUNDS, activeCamYaw);
          }

          stepTrafficAI(vehicles, player, wMods.gripMultiplier, simDt);
          stepPedestrians(peds, player, vehicles, simDt);
          stepWantedDecay(player, simDt);

          // 6-Star Police Pursuit & Escape logic
          const pursuitRes = stepPolicePursuitAndEscape(player, vehicles, peds, simDt);
          if (pursuitRes.escaped) {
            audioRef.current.playMissionChime(true);
            showToast('¡Escapaste de la policía! +$100', 3.4);
          }

          // Police reinforcement spawning scaling from 1★ to 6★
          if (player.wantedLevel >= 1) {
            const desiredPolice = Math.min(6, Math.max(1, player.wantedLevel));
            const policeCars = vehicles.filter((v) => v.kind === 'police' && v.occupiedBy !== 'player');
            const healthyNear = policeCars.filter((v) => v.hp > 0 && haversineMeters(v, player) < 250);

            if (!player.wantedEscaping && healthyNear.length < desiredPolice) {
              const farOrWrecked = policeCars.find(
                (v) => v.hp <= 0 || haversineMeters(v, player) > 290
              );
              const ang = Math.random() * Math.PI * 2;
              const distDeg = 0.00145;
              const spawnNode = findNearestRoadNode({
                lat: player.lat + Math.sin(ang) * distDeg,
                lng: player.lng + Math.cos(ang) * distDeg,
              });
              const targetN = spawnNode.neighbors[0] ?? spawnNode.id;

              if (farOrWrecked) {
                farOrWrecked.lat = spawnNode.lat;
                farOrWrecked.lng = spawnNode.lng;
                farOrWrecked.hp = farOrWrecked.maxHp;
                farOrWrecked.frontDamage = 0;
                farOrWrecked.rearDamage = 0;
                farOrWrecked.sideDamage = 0;
                farOrWrecked.occupiedBy = 'npc';
                farOrWrecked.sirenOn = true;
                farOrWrecked.speed = 12;
                farOrWrecked.aiTargetNodeId = targetN;
              } else if (policeCars.length < 8) {
                const spec = VEHICLE_SPECS.police;
                vehicles.push({
                  id: `veh-cop-reinf-${nextPoliceSpawnIdRef.current++}`,
                  kind: 'police',
                  name: spec.name,
                  lat: spawnNode.lat,
                  lng: spawnNode.lng,
                  heading: 0,
                  speed: 14,
                  lateralSpeed: 0,
                  steerAngle: 0,
                  pitchImpulse: 0,
                  maxSpeed: spec.maxSpeed,
                  accel: spec.accel,
                  turnRate: spec.turnRate,
                  lengthM: spec.lengthM,
                  widthM: spec.widthM,
                  mass: spec.mass,
                  hp: spec.hp,
                  maxHp: spec.hp,
                  frontDamage: 0,
                  rearDamage: 0,
                  sideDamage: 0,
                  smokeTimer: 0,
                  color: spec.colors[0],
                  accentColor: spec.accentColor,
                  occupiedBy: 'npc',
                  sirenOn: true,
                  hitFlash: 0,
                  aiTargetNodeId: targetN,
                  aiPrevNodeId: spawnNode.id,
                  aiWaitTimer: 0,
                });
              }
            }
          }

          resolveCollisions(vehicles, player, peds, simDt, {
            onCrash: (cLat, cLng, sev) => {
              hitstopTimerRef.current = 0.045;
              traumaRef.current = Math.min(1, traumaRef.current + 0.35 + sev * 0.45);
              particles3d.spawnBurst(cLat, cLng, 16, 8, '#fbbf24', 'spark', 3.4);
              audioRef.current.playCrash(sev);
            },
            onPedHit: (ped) => {
              hitstopTimerRef.current = 0.032;
              traumaRef.current = Math.min(1, traumaRef.current + 0.28);
              particles3d.spawnBurst(ped.lat, ped.lng, 10, 4.5, '#ef4444', 'blood', 2.8);
              audioRef.current.playCrash(0.35);
            },
          });

          const mOutcome = stepActiveMission(missions, player, simDt);
          if (mOutcome.completedMission) {
            completedCountRef.current += 1;
            setMissionsUi([...missions]);
            audioRef.current.playMissionChime(true);
            showToast(`¡Misión completada! +$${mOutcome.completedMission.rewardCash}`, 3.2);
          } else if (mOutcome.failedMission) {
            setMissionsUi([...missions]);
            showToast('Tiempo agotado en la misión', 2.5);
          }

          // Progressive Custom Map GPS Route consumption (disappears as player drives over it)
          const cwp = customWaypointRef.current;
          if (cwp) {
            if (cwp.routePath.length >= 2) {
              cwp.routePath = consumeRouteProgress(cwp.routePath, player);
            }
            if (haversineMeters(player, cwp) <= 18) {
              customWaypointRef.current = null;
              setCustomWaypointUi(null);
              audioRef.current.playMissionChime(true);
              showToast(`¡Llegaste a ${cwp.label}!`, 3.0);
            }
          }

          // Detect sector/neighborhood crossing for GTA-style zone banner
          const currentSector = getSectorName(player.lat, player.lng);
          if (currentSector !== lastSectorRef.current) {
            lastSectorRef.current = currentSector;
            const sxz = latLngToMetersXZ(player.lat, player.lng);
            zoneBannerRef.current = {
              info: {
                title: currentSector,
                altitudeM: Math.round(elevationMetersAtXZ(sxz.x, sxz.z)),
              },
              timer: 3.0,
            };
          }

          if (player.hp <= 0 || player.bustedProgress >= 1) {
            endReasonRef.current = player.bustedProgress >= 1 ? 'busted' : 'wasted';
            phaseRef.current = 'gameover';
            syncBodyState('gameover');
            audioRef.current.silenceLoops();
            keysHeldRef.current = {};
            touchHeldRef.current = {};
          }

          particles3d.stepAndSync(simDt);

          const anySiren = player.wantedLevel > 0 || Boolean(playerVeh?.sirenOn);
          audioRef.current.updateDrivingLoops(
            Boolean(playerVeh),
            playerVeh ? playerVeh.speed : 0,
            anySiren,
            simDt
          );
        }

        // Smooth 3D Racing / Third-Person Chase Camera
        const pxz = latLngToMetersXZ(player.lat, player.lng);
        const pgy = groundHeightAtXZ(pxz.x, pxz.z);
        _targetWorld.set(pxz.x, pgy, pxz.z);

        const inVeh = Boolean(player.vehicleId);
        const activeVeh = inVeh ? vehicles.find((v) => v.id === player.vehicleId) ?? null : null;

        if (inVeh) {
          // Racing chase camera aligns quickly behind vehicle travel vector with slight drift lag
          const driftSlipOffset = activeVeh ? THREE.MathUtils.clamp(activeVeh.lateralSpeed * 0.015, -0.22, 0.22) : 0;
          const headingDiff = normalizeAngle(player.heading - driftSlipOffset - cameraYawRef.current);
          cameraYawRef.current = normalizeAngle(cameraYawRef.current + headingDiff * (1 - Math.exp(-6.8 * dt)));
          if (!draggingLookRef.current.active && player.speed > 2) {
            userOrbitOffsetRef.current *= Math.exp(-2.6 * dt);
          }
        } else if (!draggingLookRef.current.active) {
          if (player.speed > 1.2) {
            const headingDiff = normalizeAngle(player.heading - cameraYawRef.current);
            cameraYawRef.current = normalizeAngle(cameraYawRef.current + headingDiff * (1 - Math.exp(-1.4 * dt)));
          }
        }

        const effectiveYaw = normalizeAngle(cameraYawRef.current + userOrbitOffsetRef.current);
        const fwdX = Math.cos(effectiveYaw);
        const fwdZ = Math.sin(effectiveYaw);

        const preset = cameraPresetRef.current;
        let camDist = inVeh ? 7.9 + Math.min(3.1, player.speed * 0.08) : 5.6;
        let camH = inVeh ? 3.15 : 2.55;
        let lookAhead = inVeh ? 6.0 : 2.2;
        let lookY = inVeh ? 1.4 : 1.55;

        if (preset === 'far') {
          camDist = inVeh ? 13.5 + Math.min(3.8, player.speed * 0.1) : 9.4;
          camH = inVeh ? 5.3 : 4.2;
          lookAhead = inVeh ? 7.5 : 3.2;
        } else if (preset === 'hood') {
          camDist = inVeh ? -0.45 : 2.6;
          camH = inVeh ? 1.72 : 1.95;
          lookAhead = inVeh ? 13.0 : 5.0;
          lookY = inVeh ? 1.32 : 1.65;
        }

        const pitchExtraY = Math.sin(cameraPitchRef.current - 0.24) * camDist * 0.85;
        const desiredCamX = _targetWorld.x - fwdX * camDist;
        const desiredCamZ = _targetWorld.z - fwdZ * camDist;
        const groundUnderCam = groundHeightAtXZ(desiredCamX, desiredCamZ);
        const desiredCamY = Math.max(groundUnderCam + 1.1, _targetWorld.y + camH + pitchExtraY);

        const shakeMag = traumaRef.current * traumaRef.current * 0.65;
        const shakeX = (Math.random() * 2 - 1) * shakeMag;
        const shakeY = (Math.random() * 2 - 1) * shakeMag;

        camera.position.x = THREE.MathUtils.damp(camera.position.x, desiredCamX + shakeX, 12, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, desiredCamZ + shakeX, 12, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, desiredCamY + shakeY, 12, dt);

        _lookTarget.set(
          _targetWorld.x + fwdX * lookAhead,
          _targetWorld.y + lookY,
          _targetWorld.z + fwdZ * lookAhead
        );
        camera.lookAt(_lookTarget);

        // Racing dynamic FOV expansion (58 -> 76 deg at top speed)
        const targetFov = inVeh ? 58 + Math.min(18, player.speed * 0.48) : 56;
        if (Math.abs(camera.fov - targetFov) > 0.1) {
          camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
          camera.updateProjectionMatrix();
        }
      }

      const { nightAmount } = weatherRig.update(weather, camera.position, _targetWorld, dt);
      syncEntitiesToScene(dt, timeSec, nightAmount, wMods.headlightsOn);

      const nearbyVehicle =
        phase === 'playing' && !player.vehicleId
          ? findNearestStealableVehicle(player.lat, player.lng, vehicles)
          : null;
      const nearbyMission =
        phase === 'playing' ? findNearestAvailableMission(player, missions) : null;
      const activeM = missions.find((m) => m.status === 'active') ?? null;

      let nearbyRingXZ: { x: number; z: number } | null = null;
      if (nearbyVehicle) {
        nearbyRingXZ = latLngToMetersXZ(nearbyVehicle.lat, nearbyVehicle.lng);
      } else if (nearbyMission) {
        nearbyRingXZ = latLngToMetersXZ(nearbyMission.pickupLat, nearbyMission.pickupLng);
      }

      const cwpActive = customWaypointRef.current;
      const activeRoute: LatLng[] = activeM
        ? activeM.routePath
        : cwpActive
        ? cwpActive.routePath
        : [];
      const beaconTarget: LatLng | null = activeM
        ? activeM.stage === 'to_pickup'
          ? { lat: activeM.pickupLat, lng: activeM.pickupLng }
          : { lat: activeM.targetLat, lng: activeM.targetLng }
        : cwpActive
        ? { lat: cwpActive.lat, lng: cwpActive.lng }
        : null;
      const beaconColor = activeM ? '#10b981' : '#38bdf8';

      worldProps.updateDynamicMarkers(
        timeSec,
        activeRoute,
        beaconTarget,
        beaconColor,
        nearbyRingXZ,
        nightAmount
      );

      renderer.render(scene, camera);

      // Update pooled BOTW-style NPC dialogue speech bubbles (60fps zero-React-render projection)
      const showBubbles = phase === 'playing' && !mapModalOpenRef.current;
      if (showBubbles) {
        camera.getWorldDirection(_camFwd);
        const talkingCandidates: Array<{ ped: Pedestrian; x: number; y: number; dist: number }> = [];
        const vpW = window.innerWidth;
        const vpH = window.innerHeight;

        for (const ped of peds) {
          if (!ped.dialogueText || ped.state === 'ko') continue;
          const dist = haversineMeters(player, ped);
          if (dist > 28) continue;
          const pxz = latLngToMetersXZ(ped.lat, ped.lng);
          const pgy = groundHeightAtXZ(pxz.x, pxz.z);
          _projVec.set(pxz.x, pgy + 2.38, pxz.z);
          _pedDir.subVectors(_projVec, camera.position);
          if (_pedDir.dot(_camFwd) <= 0.5) continue;
          _projVec.project(camera);
          if (_projVec.z > 1) continue;
          const sx = (_projVec.x * 0.5 + 0.5) * vpW;
          const sy = (-_projVec.y * 0.5 + 0.5) * vpH;
          if (sx < 40 || sx > vpW - 40 || sy < 30 || sy > vpH - 40) continue;
          talkingCandidates.push({ ped, x: sx, y: sy, dist });
        }

        talkingCandidates.sort((a, b) => a.dist - b.dist);
        for (let b = 0; b < 4; b++) {
          const el = speechBubbleRefs.current[b];
          const textEl = speechTextRefs.current[b];
          const roleEl = speechRoleRefs.current[b];
          if (!el || !textEl || !roleEl) continue;
          const item = talkingCandidates[b];
          if (!item) {
            el.style.display = 'none';
          } else {
            el.style.display = 'block';
            el.style.transform = `translate3d(${Math.round(item.x)}px, ${Math.round(item.y)}px, 0) translate(-50%, -100%)`;
            el.style.opacity = item.dist > 20 ? String(Math.max(0.25, 1 - (item.dist - 20) / 8)) : '1';
            if (textEl.textContent !== item.ped.dialogueText) {
              textEl.textContent = item.ped.dialogueText;
            }
            const roleLabel =
              item.ped.role === 'police'
                ? 'Policía'
                : item.ped.role === 'vendor'
                ? 'Vendedor'
                : 'Caldeño';
            if (roleEl.textContent !== roleLabel) {
              roleEl.textContent = roleLabel;
            }
          }
        }
      } else {
        for (let b = 0; b < 4; b++) {
          const el = speechBubbleRefs.current[b];
          if (el) el.style.display = 'none';
        }
      }

      // Update corner GTA radar minimap
      const radarCanvas = radarCanvasRef.current;
      if (radarCanvas && phase === 'playing') {
        const rCtx = radarCanvas.getContext('2d');
        if (rCtx) {
          renderRadarMinimap(rCtx, radarCanvas.width, player, vehicles, missions, customWaypointRef.current);
        }
      }

      // Throttled React HUD sync (~12Hz)
      hudSyncAcc += dt;
      if (hudSyncAcc >= 0.085) {
        hudSyncAcc = 0;
        const playerVeh = player.vehicleId
          ? vehicles.find((v) => v.id === player.vehicleId) ?? null
          : null;
        const activeDest = activeM
          ? activeM.stage === 'to_pickup'
            ? { lat: activeM.pickupLat, lng: activeM.pickupLng }
            : { lat: activeM.targetLat, lng: activeM.targetLng }
          : null;
        const pxz = latLngToMetersXZ(player.lat, player.lng);
        const curAlt = Math.round(elevationMetersAtXZ(pxz.x, pxz.z));
        const wp = customWaypointRef.current;

        setHud({
          phase: phaseRef.current,
          hp: Math.round(player.hp),
          maxHp: player.maxHp,
          stamina: Math.round(player.stamina),
          cash: Math.round(player.cash),
          wantedLevel: player.wantedLevel,
          wantedEscaping: player.wantedEscaping,
          wantedEvadeProgress: player.wantedEvadeProgress,
          bustedProgress: player.bustedProgress,
          speedKmh: playerVeh ? Math.round(Math.abs(playerVeh.speed) * 3.6) : 0,
          inVehicle: Boolean(playerVeh),
          vehicleName: playerVeh ? playerVeh.name : '',
          vehicleHp: playerVeh ? Math.round(playerVeh.hp) : 0,
          vehicleMaxHp: playerVeh ? playerVeh.maxHp : 0,
          nearbyVehicleName: nearbyVehicle ? nearbyVehicle.name : null,
          nearbyMissionTitle: nearbyMission ? nearbyMission.title : null,
          activeMission:
            activeM && activeDest
              ? {
                  title: activeM.title,
                  objectiveText:
                    activeM.stage === 'to_pickup'
                      ? `Recoger en ${activeM.pickupName}`
                      : `Ir a ${activeM.targetName}`,
                  timeLeftSec: activeM.timeLeftSec,
                  distanceM: haversineMeters(player, activeDest),
                  rewardCash: activeM.rewardCash,
                }
              : null,
          customWaypoint: wp
            ? {
                label: wp.label,
                distanceM: haversineMeters(player, wp),
              }
            : null,
          availableMissionsCount: missions.filter((m) => m.status === 'available').length,
          completedMissionsCount: completedCountRef.current,
          stolenVehiclesCount: stolenCountRef.current,
          weather: weather.current,
          weatherLabel: WEATHER_LABELS[weather.current],
          sectorName: getSectorName(player.lat, player.lng),
          altitudeM: curAlt,
          mapType: 'hybrid',
          cameraMode: cameraPresetRef.current,
          muted: audioRef.current.isMuted(),
          placesLoadedCount: placesRef.current.length,
          elapsedSec: elapsedSecRef.current,
          endReason: endReasonRef.current,
          toastText: toastRef.current ? toastRef.current.text : null,
          vehicleBanner: vehicleBannerRef.current ? vehicleBannerRef.current.info : null,
          zoneBanner: zoneBannerRef.current ? zoneBannerRef.current.info : null,
        });
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      canvasEl.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', onResize);

      particles3d.dispose();
      weatherRig.dispose();
      worldProps.dispose();
      envRT.dispose();
      renderer.dispose();
      if (canvasEl.parentNode === mount) {
        mount.removeChild(canvasEl);
      }
      worldPropsRef.current = null;
      particles3dRef.current = null;
    };
  }, [showToast, startMissionWithRoute, syncBodyState]);

  const handleTouchInput = useCallback(
    (key: 'up' | 'down' | 'left' | 'right' | 'sprintOrBrake', active: boolean) => {
      touchHeldRef.current[key] = active;
    },
    []
  );

  // Also ensure unused import is referenced cleanly (or verify CALDAS_ROAD_NODES not needed directly)
  void CALDAS_ROAD_NODES;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0b0f14]">
      {/* Dedicated Three.js 3D WebGL Viewport */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Pooled Breath-of-the-Wild style NPC Floating Speech Bubbles (60fps DOM-projected) */}
      <div className="fixed inset-0 z-10 pointer-events-none overflow-hidden">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            ref={(el) => {
              speechBubbleRefs.current[idx] = el;
            }}
            style={{
              display: 'none',
              position: 'absolute',
              left: 0,
              top: 0,
              willChange: 'transform',
            }}
          >
            <div
              className="relative max-w-[195px] rounded-xl border border-amber-300/45 px-2.5 py-1.5 shadow-xl"
              style={{ backgroundColor: 'rgba(13, 18, 25, 0.92)' }}
            >
              <span
                ref={(el) => {
                  speechRoleRefs.current[idx] = el;
                }}
                className="block text-[9px] font-bold uppercase tracking-wider text-amber-400 leading-none mb-0.5"
              />
              <span
                ref={(el) => {
                  speechTextRefs.current[idx] = el;
                }}
                className="block text-[11px] font-medium text-[#f4f1ea] leading-snug"
              />
              <div
                className="w-2.5 h-2.5 rotate-45 border-r border-b border-amber-300/45 absolute left-1/2 -translate-x-1/2 -bottom-1.5"
                style={{ backgroundColor: 'rgba(13, 18, 25, 0.92)' }}
              />
            </div>
          </div>
        ))}
      </div>

      {/* World Data & Map Attribution Footer */}
      <div className="fixed bottom-1.5 right-3 z-20 pointer-events-none text-[10px] text-[#f4f1ea]/75 bg-[#0b0f14]/75 px-2 py-0.5 rounded">
        Caldas, Antioquia · Datos viales © OpenStreetMap · Mapa Google Maps
      </div>

      {hud.phase === 'title' && <TitleOverlay onStart={() => startGame(true)} />}

      <GameHud
        hud={hud}
        missions={missionsUi}
        missionBoardOpen={missionBoardOpen}
        radarCanvasRef={radarCanvasRef}
        onToggleMissionBoard={() => setMissionBoardOpen((prev) => !prev)}
        onStartMission={startMissionWithRoute}
        onCycleWeather={handleCycleWeather}
        onCycleCamera={handleCycleCamera}
        onOpenMap={handleOpenMap}
        onClearWaypoint={handleClearWaypoint}
        onToggleMute={handleToggleMute}
        onPause={togglePause}
        onRestart={() => resetWorld('playing')}
        onTouchInput={handleTouchInput}
        onTriggerInteract={() => {
          justPressedRef.current.interact = true;
        }}
        onTriggerMissionKey={() => {
          justPressedRef.current.mission = true;
        }}
      />

      <MapPickerModal
        open={mapModalOpen}
        playerPos={{ lat: playerRef.current.lat, lng: playerRef.current.lng }}
        missions={missionsUi}
        customWaypoint={customWaypointUi}
        quotaExceeded={quotaExceeded}
        onClose={() => setMapModalOpen(false)}
        onSelectDestination={handleSelectCustomDestination}
        onClearDestination={handleClearWaypoint}
      />

      <StatusModal
        hud={hud}
        onResume={togglePause}
        onRestart={() => resetWorld('playing')}
        onReturnTitle={() => resetWorld('title')}
      />
    </div>
  );
};
