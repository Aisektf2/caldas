import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GameAudio } from '../game/audio';
import {
  CALDAS_CENTER,
  CALDAS_OFFLINE_PLACES,
  CALDAS_URBAN_BOUNDS,
  elevationMetersAtXZ,
  findNearestRoadNode,
  findShortestRoadPath,
  getRoadNameAtXZ,
  getSectorName,
  getTerrainSlopeXZ,
  groundHeightAtXZ,
  haversineMeters,
  latLngToMetersXZ,
  latToZ,
  lngToX,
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
import { createChaseCameraState, stepChaseCamera, type ChaseCameraState } from '../game/camera';
import {
  applyCharacterSeatedPose,
  createCharacterGroup,
  createVehicleGroup,
  resetCharacterStandingPose,
  updateVehicleDamageVisuals,
  type CharacterRig,
  type VehicleRig,
} from '../game3d/models3d';
import { ParticlePool3D } from '../game3d/particles3d';
import { createWeather3DRig } from '../game3d/weather3d';
import { createCaldasWorldProps3D, type WorldProps3D } from '../game3d/worldProps3d';
import { DocumentAnalyzerModal } from './DocumentAnalyzerModal';
import { GameHud } from './GameHud';
import type { GtaMinimapLiveState } from './GtaMinimap';
import { MapPickerModal } from './MapPickerModal';
import { StatusModal } from './StatusModal';
import { TitleOverlay } from './TitleOverlay';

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
  sectorName: 'Parque Principal',
  roadName: 'Calle 129 Sur',
  altitudeM: 1753,
  mapType: 'hybrid',
  cameraMode: 'chase',
  muted: false,
  placesLoadedCount: CALDAS_OFFLINE_PLACES.length,
  elapsedSec: 0,
  endReason: null,
  toastText: null,
  vehicleBanner: null,
  zoneBanner: null,
};

function hudSnapshotsEqual(a: HudSnapshot, b: HudSnapshot): boolean {
  if (
    a.phase !== b.phase ||
    a.hp !== b.hp ||
    a.stamina !== b.stamina ||
    a.cash !== b.cash ||
    a.wantedLevel !== b.wantedLevel ||
    a.wantedEscaping !== b.wantedEscaping ||
    Math.round(a.wantedEvadeProgress * 100) !== Math.round(b.wantedEvadeProgress * 100) ||
    Math.round(a.bustedProgress * 100) !== Math.round(b.bustedProgress * 100) ||
    a.speedKmh !== b.speedKmh ||
    a.inVehicle !== b.inVehicle ||
    a.vehicleName !== b.vehicleName ||
    a.vehicleHp !== b.vehicleHp ||
    a.nearbyVehicleName !== b.nearbyVehicleName ||
    a.nearbyMissionTitle !== b.nearbyMissionTitle ||
    a.availableMissionsCount !== b.availableMissionsCount ||
    a.completedMissionsCount !== b.completedMissionsCount ||
    a.stolenVehiclesCount !== b.stolenVehiclesCount ||
    a.weather !== b.weather ||
    a.sectorName !== b.sectorName ||
    a.roadName !== b.roadName ||
    a.cameraMode !== b.cameraMode ||
    a.muted !== b.muted ||
    a.endReason !== b.endReason ||
    a.toastText !== b.toastText ||
    a.vehicleBanner !== b.vehicleBanner ||
    a.zoneBanner !== b.zoneBanner
  ) {
    return false;
  }
  if (a.phase !== 'playing' && Math.floor(a.elapsedSec) !== Math.floor(b.elapsedSec)) {
    return false;
  }
  if (Boolean(a.activeMission) !== Boolean(b.activeMission)) return false;
  if (a.activeMission && b.activeMission) {
    if (
      a.activeMission.title !== b.activeMission.title ||
      a.activeMission.objectiveText !== b.activeMission.objectiveText ||
      Math.ceil(a.activeMission.timeLeftSec) !== Math.ceil(b.activeMission.timeLeftSec) ||
      Math.round(a.activeMission.distanceM) !== Math.round(b.activeMission.distanceM)
    ) {
      return false;
    }
  }
  if (Boolean(a.customWaypoint) !== Boolean(b.customWaypoint)) return false;
  if (a.customWaypoint && b.customWaypoint) {
    if (
      a.customWaypoint.label !== b.customWaypoint.label ||
      Math.round(a.customWaypoint.distanceM) !== Math.round(b.customWaypoint.distanceM)
    ) {
      return false;
    }
  }
  return true;
}

export const CaldasWorld: React.FC = () => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const speechBubbleRefs = useRef<Array<HTMLDivElement | null>>([null, null, null, null]);
  const speechTextRefs = useRef<Array<HTMLSpanElement | null>>([null, null, null, null]);
  const speechRoleRefs = useRef<Array<HTMLSpanElement | null>>([null, null, null, null]);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [missionBoardOpen, setMissionBoardOpen] = useState(false);
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [missionsUi, setMissionsUi] = useState<SideMission[]>(() =>
    buildMissionsFromAnchors(CALDAS_OFFLINE_PLACES)
  );
  const [placesUi] = useState<CaldasPlace[]>(() => CALDAS_OFFLINE_PLACES);
  const [customWaypointUi, setCustomWaypointUi] = useState<CustomWaypoint | null>(null);

  const mapModalOpenRef = useRef(false);
  mapModalOpenRef.current = mapModalOpen;
  const docModalOpenRef = useRef(false);
  docModalOpenRef.current = docModalOpen;

  const phaseRef = useRef<GamePhase>('title');
  const cameraPresetRef = useRef<CameraPreset>('chase');
  const chaseCamStateRef = useRef<ChaseCameraState>(createChaseCameraState(-Math.PI / 2));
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
  const missionsRef = useRef<SideMission[]>(buildMissionsFromAnchors(CALDAS_OFFLINE_PLACES));
  const customWaypointRef = useRef<CustomWaypoint | null>(null);
  const placesRef = useRef<CaldasPlace[]>(CALDAS_OFFLINE_PLACES);
  const minimapLiveRef = useRef<GtaMinimapLiveState>({
    player: playerRef.current,
    vehicles: vehiclesRef.current,
    missions: missionsRef.current,
    customWaypoint: customWaypointRef.current,
    cameraYaw: chaseCamStateRef.current.yaw,
    timeSec: 0,
  });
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

  const keysHeldRef = useRef<Record<string, boolean>>({});
  const touchHeldRef = useRef<Record<string, boolean>>({});
  const justPressedRef = useRef<{
    interact: boolean;
    honk: boolean;
    mission: boolean;
  }>({ interact: false, honk: false, mission: false });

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
      minimapLiveRef.current.player = playerRef.current;
      minimapLiveRef.current.vehicles = vehiclesRef.current;
      minimapLiveRef.current.missions = missionsRef.current;
      minimapLiveRef.current.customWaypoint = null;
      setCustomWaypointUi(null);
      weatherRef.current = createInitialWeather();
      particles3dRef.current?.reset();
      chaseCamStateRef.current = createChaseCameraState(playerRef.current.heading);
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
      setDocModalOpen(false);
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
        chaseCamStateRef.current = createChaseCameraState(playerRef.current.heading);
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
      setDocModalOpen(false);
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
    setDocModalOpen(false);
    setMapModalOpen(true);
  }, []);

  const handleOpenDocs = useCallback(() => {
    keysHeldRef.current = {};
    touchHeldRef.current = {};
    draggingLookRef.current.active = false;
    setMissionBoardOpen(false);
    setMapModalOpen(false);
    setDocModalOpen(true);
  }, []);

  const handleClearWaypoint = useCallback(() => {
    customWaypointRef.current = null;
    minimapLiveRef.current.customWaypoint = null;
    setCustomWaypointUi(null);
    showToast('Destino GPS cancelado', 1.8);
  }, [showToast]);

  const handleSelectCustomDestination = useCallback(
    (dest: LatLng, label: string) => {
      const origin = { lat: playerRef.current.lat, lng: playerRef.current.lng };
      const offlineRoute = findShortestRoadPath(origin, dest);
      const wp: CustomWaypoint = {
        lat: dest.lat,
        lng: dest.lng,
        label,
        routePath: offlineRoute,
      };
      customWaypointRef.current = wp;
      minimapLiveRef.current.customWaypoint = wp;
      setCustomWaypointUi({ ...wp });
      audioRef.current.playMissionChime(false);
      showToast(`Ruta GPS trazada: ${label}`, 2.6);
    },
    [showToast]
  );

  const startMissionWithRoute = useCallback(
    (missionId: string) => {
      const targetMission = missionsRef.current.find((m) => m.id === missionId);
      if (!targetMission || targetMission.status === 'completed') return;

      const offlineRoute = findShortestRoadPath(
        { lat: playerRef.current.lat, lng: playerRef.current.lng },
        { lat: targetMission.targetLat, lng: targetMission.targetLng }
      );
      activateMission(targetMission, missionsRef.current, offlineRoute);
      setMissionsUi([...missionsRef.current]);
      setMissionBoardOpen(false);
      audioRef.current.playMissionChime(false);
      showToast(`Misión activa: ${targetMission.title}`, 2.8);
    },
    [showToast]
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      startGame(false);
    } else {
      syncBodyState('title');
    }
  }, [startGame, syncBodyState]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        if (e.code === 'Escape' && docModalOpenRef.current) {
          setDocModalOpen(false);
        }
        return;
      }

      audioRef.current.unlock();
      const code = e.code;

      if (mapModalOpenRef.current) {
        if (code === 'Escape' || code === 'KeyG') {
          e.preventDefault();
          setMapModalOpen(false);
        }
        return;
      }

      if (phaseRef.current === 'title') {
        if (code === 'Enter' || code === 'Space') {
          e.preventDefault();
          startGame();
        } else if (code === 'KeyG' && !e.repeat) {
          e.preventDefault();
          handleOpenMap();
        }
        return;
      }

      if (docModalOpenRef.current) {
        if (code === 'Escape' || code === 'KeyU') {
          e.preventDefault();
          setDocModalOpen(false);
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
      } else if (code === 'KeyU' && !e.repeat) {
        e.preventDefault();
        handleOpenDocs();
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
  }, [handleCycleCamera, handleCycleWeather, handleOpenDocs, handleOpenMap, handleToggleMute, resetWorld, startGame, togglePause]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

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
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute('data-testid', 'game-canvas');
    mount.appendChild(renderer.domElement);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    maxAnisotropyRef.current = renderer.capabilities.getMaxAnisotropy();

    const scene = new THREE.Scene();

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      58,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.5,
      2400
    );
    camera.position.set(45, 22, 48);

    const weatherRig = createWeather3DRig(scene, isSoftwareGl);
    const worldProps = createCaldasWorldProps3D(scene, maxAnisotropyRef.current);
    worldPropsRef.current = worldProps;
    if (placesRef.current.length > 0) {
      worldProps.setLivePlaces(placesRef.current);
    }

    // Real Dynamic Vehicle Lighting Rig (illuminates asphalt, curbs, walls, trees & pedestrians!)
    const headlightLeft = new THREE.SpotLight(0xfff5d6, 0, 56, 0.52, 0.52, 1.35);
    const headlightRight = new THREE.SpotLight(0xfff5d6, 0, 56, 0.52, 0.52, 1.35);
    const headlightTargetL = new THREE.Object3D();
    const headlightTargetR = new THREE.Object3D();
    headlightLeft.target = headlightTargetL;
    headlightRight.target = headlightTargetR;
    scene.add(headlightLeft, headlightRight, headlightTargetL, headlightTargetR);

    const taillightGlow = new THREE.PointLight(0xff2828, 0, 15, 1.7);
    const sirenLightRed = new THREE.PointLight(0xef4444, 0, 26, 1.6);
    const sirenLightBlue = new THREE.PointLight(0x3b82f6, 0, 26, 1.6);
    scene.add(taillightGlow, sirenLightRed, sirenLightBlue);

    const particles3d = new ParticlePool3D(scene, 280);
    particles3dRef.current = particles3d;

    const playerRig = createCharacterGroup({
      shirtColor: '#10b981',
      hairColor: '#111827',
      isPlayer: true,
      isSoftwareGl,
    });
    scene.add(playerRig.root);

    const vehicleRigs = new Map<string, VehicleRig>();
    const pedRigs = new Map<string, CharacterRig>();

    const activeVehIds = new Set<string>();
    const activePedIds = new Set<string>();

    const syncEntitiesToScene = (
      dt: number,
      timeSec: number,
      nightAmount: number,
      headlightsOn: boolean,
      prewarmAll = false
    ) => {
      const vehicles = vehiclesRef.current;
      const peds = pedestriansRef.current;
      const player = playerRef.current;
      const camX = camera.position.x;
      const camZ = camera.position.z;

      const VEH_CULL_DIST_SQ = 285 * 285;
      const VEH_DETAIL_DIST_SQ = 95 * 95;
      const PED_CULL_DIST_SQ = 155 * 155;
      const PED_ANIM_DIST_SQ = 75 * 75;

      activeVehIds.clear();
      for (let i = 0; i < vehicles.length; i++) {
        const v = vehicles[i];
        activeVehIds.add(v.id);
        let rig = vehicleRigs.get(v.id);
        if (!rig) {
          rig = createVehicleGroup(v, isSoftwareGl);
          vehicleRigs.set(v.id, rig);
          scene.add(rig.root);
        }

        const vx = lngToX(v.lng);
        const vz = latToZ(v.lat);
        const isPlayerVeh = v.occupiedBy === 'player';
        const dxCam = vx - camX;
        const dzCam = vz - camZ;
        const camDistSq = dxCam * dxCam + dzCam * dzCam;

        // Distance-cull far NPC vehicles hidden behind Caldas buildings & fog (bypassed during startup pre-warm)
        if (!prewarmAll && !isPlayerVeh && camDistSq > VEH_CULL_DIST_SQ) {
          if (rig.root.visible) rig.root.visible = false;
          continue;
        }
        if (!rig.root.visible) rig.root.visible = true;

        const gy = groundHeightAtXZ(vx, vz);
        // Sit tires cleanly flush on top of stratified road/plaza surface (+0.16m)
        rig.root.position.set(vx, gy + 0.16, vz);
        rig.root.rotation.y = -v.heading;

        if (isPlayerVeh || camDistSq < VEH_DETAIL_DIST_SQ) {
          const spinDelta = (v.speed * dt) / rig.wheelRadius;
          if (spinDelta !== 0) {
            for (let w = 0; w < rig.wheels.length; w++) {
              rig.wheels[w].rotation.z -= spinDelta;
            }
          }
          for (let p = 0; p < rig.frontSteerPivots.length; p++) {
            rig.frontSteerPivots[p].rotation.y = THREE.MathUtils.damp(
              rig.frontSteerPivots[p].rotation.y,
              -v.steerAngle,
              14,
              dt
            );
          }
          if (rig.steeringWheel) {
            rig.steeringWheel.rotation.x = THREE.MathUtils.damp(
              rig.steeringWheel.rotation.x,
              v.steerAngle * 2.2,
              14,
              dt
            );
          }

          const slope = getTerrainSlopeXZ(vx, vz, v.heading);
          const targetPitchZ = THREE.MathUtils.clamp(slope.pitch + v.pitchImpulse, -0.32, 0.32);
          const targetRollX =
            v.kind === 'moto'
              ? THREE.MathUtils.clamp(
                  slope.roll - v.steerAngle * Math.min(1, Math.abs(v.speed) / 14) * 0.42,
                  -0.44,
                  0.44
                )
              : THREE.MathUtils.clamp(slope.roll + v.lateralSpeed * 0.032, -0.24, 0.24);
          rig.chassisPivot.rotation.z = THREE.MathUtils.damp(rig.chassisPivot.rotation.z, targetPitchZ, 12, dt);
          rig.chassisPivot.rotation.x = THREE.MathUtils.damp(rig.chassisPivot.rotation.x, targetRollX, 12, dt);
        } else {
          rig.chassisPivot.rotation.z = 0;
          rig.chassisPivot.rotation.x = 0;
        }

        const showNpcDriver = v.occupiedBy === 'npc';
        if (rig.npcDriverSilhouette.visible !== showNpcDriver) {
          rig.npcDriverSilhouette.visible = showNpcDriver;
        }

        updateVehicleDamageVisuals(rig, v);
        if (v.hp > 0 && v.hp < v.maxHp * 0.55 && phaseRef.current === 'playing') {
          v.smokeTimer -= dt;
          if (v.smokeTimer <= 0) {
            v.smokeTimer = v.hp < v.maxHp * 0.25 ? 0.07 : 0.16;
            const hoodX = vx + Math.cos(v.heading) * (v.lengthM * 0.34);
            const hoodZ = vz + Math.sin(v.heading) * (v.lengthM * 0.34);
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

        const lightsActive = headlightsOn || isPlayerVeh || v.sirenOn;
        rig.headlightLenses.emissiveIntensity = lightsActive ? 2.8 : 0.35;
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

        const emState = v.hitFlash > 0 ? 2 : v.hp <= 0 ? 1 : 0;
        if (rig.lastEmissiveState !== emState) {
          rig.lastEmissiveState = emState;
          rig.bodyMat.emissive.setHex(emState === 2 ? 0xffffff : emState === 1 ? 0x3f3f46 : 0x000000);
          rig.bodyMat.emissiveIntensity = emState === 2 ? 0.65 : 0;
        }
      }

      for (const [id, rig] of vehicleRigs) {
        if (!activeVehIds.has(id)) {
          if (playerRig.root.parent === rig.driverSeatAnchor) {
            scene.add(playerRig.root);
          }
          scene.remove(rig.root);
          vehicleRigs.delete(id);
        }
      }

      activePedIds.clear();
      for (let i = 0; i < peds.length; i++) {
        const ped = peds[i];
        activePedIds.add(ped.id);
        let rig = pedRigs.get(ped.id);
        if (!rig) {
          rig = createCharacterGroup({
            shirtColor: ped.shirtColor,
            hairColor: ped.hairColor,
            isPolice: ped.role === 'police',
            isSoftwareGl,
          });
          pedRigs.set(ped.id, rig);
          scene.add(rig.root);
        }

        const px = lngToX(ped.lng);
        const pz = latToZ(ped.lat);
        const dxCam = px - camX;
        const dzCam = pz - camZ;
        const camDistSq = dxCam * dxCam + dzCam * dzCam;

        if (!prewarmAll && camDistSq > PED_CULL_DIST_SQ) {
          if (rig.root.visible) rig.root.visible = false;
          continue;
        }
        if (!rig.root.visible) rig.root.visible = true;

        const gy = groundHeightAtXZ(px, pz);
        rig.root.position.set(px, gy + 0.14, pz);
        rig.root.rotation.y = -ped.heading;

        if (ped.state === 'ko') {
          rig.bodyPivot.rotation.z = -Math.PI / 2;
          rig.bodyPivot.position.y = 0.24;
          rig.legL.rotation.z = 0;
          rig.legR.rotation.z = 0;
          rig.armL.rotation.z = 0;
          rig.armR.rotation.z = 0;
        } else if (camDistSq < PED_ANIM_DIST_SQ) {
          rig.bodyPivot.rotation.z = 0;
          const amp = ped.state === 'flee' ? 0.72 : 0.45;
          const s = Math.sin(ped.walkPhase);
          rig.legL.rotation.z = s * amp;
          rig.legR.rotation.z = -s * amp;
          rig.armL.rotation.z = -s * amp * 0.85;
          rig.armR.rotation.z = s * amp * 0.85;
          rig.bodyPivot.position.y = Math.abs(s) * 0.05;
        } else {
          rig.bodyPivot.rotation.z = 0;
          rig.bodyPivot.position.y = 0;
        }

        const hitOn = ped.hitFlash > 0;
        if (rig.lastEmissiveActive !== hitOn) {
          rig.lastEmissiveActive = hitOn;
          rig.shirtMat.emissive.setHex(hitOn ? 0xffffff : 0x000000);
          rig.shirtMat.emissiveIntensity = hitOn ? 0.75 : 0;
        }
      }

      for (const [id, rig] of pedRigs) {
        if (!activePedIds.has(id)) {
          scene.remove(rig.root);
          pedRigs.delete(id);
        }
      }

      const activeSeatedVeh = player.vehicleId
        ? vehicles.find((v) => v.id === player.vehicleId) ?? null
        : null;
      const activeSeatedRig = activeSeatedVeh ? vehicleRigs.get(activeSeatedVeh.id) ?? null : null;

      if (activeSeatedVeh && activeSeatedRig) {
        if (playerRig.root.parent !== activeSeatedRig.driverSeatAnchor) {
          activeSeatedRig.driverSeatAnchor.add(playerRig.root);
        }
        applyCharacterSeatedPose(playerRig, activeSeatedRig.kind, activeSeatedVeh.steerAngle);
        playerRig.root.visible = cameraPresetRef.current !== 'hood';
      } else {
        if (playerRig.root.parent !== scene) {
          scene.add(playerRig.root);
        }
        resetCharacterStandingPose(playerRig);
        playerRig.root.visible = true;

        const px = lngToX(player.lng);
        const pz = latToZ(player.lat);
        const pgy = groundHeightAtXZ(px, pz);
        playerRig.root.position.set(px, pgy + 0.14, pz);
        playerRig.root.rotation.y = -player.heading;

        const movingRatio = Math.min(1, player.speed / 6.5);
        const s = Math.sin(player.walkPhase);
        playerRig.legL.rotation.z = s * 0.65 * movingRatio;
        playerRig.legR.rotation.z = -s * 0.65 * movingRatio;
        playerRig.armL.rotation.z = -s * 0.58 * movingRatio;
        playerRig.armR.rotation.z = s * 0.58 * movingRatio;
        playerRig.bodyPivot.position.y = Math.abs(s) * 0.07 * movingRatio;
      }

      const pHitOn = player.hitFlash > 0;
      if (playerRig.lastEmissiveActive !== pHitOn) {
        playerRig.lastEmissiveActive = pHitOn;
        playerRig.shirtMat.emissive.setHex(pHitOn ? 0xef4444 : 0x000000);
        playerRig.shirtMat.emissiveIntensity = pHitOn ? 0.8 : 0;
      }

      // -----------------------------------------------------------------------
      // REAL DYNAMIC VEHICLE SPOTLIGHTS, BRAKE GLOW & POLICE SIREN BOUNCE LIGHTS
      // -----------------------------------------------------------------------
      if (activeSeatedVeh) {
        const ax = lngToX(activeSeatedVeh.lng);
        const az = latToZ(activeSeatedVeh.lat);
        const agy = groundHeightAtXZ(ax, az);
        const fx = Math.cos(activeSeatedVeh.heading);
        const fz = Math.sin(activeSeatedVeh.heading);
        const rx = -fz;
        const rz = fx;
        const halfL = activeSeatedVeh.lengthM * 0.5;
        const lampHalfW = activeSeatedVeh.kind === 'moto' ? 0.0 : activeSeatedVeh.widthM * 0.34;
        const lampH = activeSeatedVeh.kind === 'chiva' ? 0.92 : 0.72;

        const beamPower =
          nightAmount > 0.1 || headlightsOn
            ? 24 + nightAmount * 36
            : 6.5;

        const lx = ax + fx * (halfL + 0.15) - rx * lampHalfW;
        const lz = az + fz * (halfL + 0.15) - rz * lampHalfW;
        const rxPos = ax + fx * (halfL + 0.15) + rx * lampHalfW;
        const rzPos = az + fz * (halfL + 0.15) + rz * lampHalfW;

        headlightLeft.position.set(lx, agy + lampH, lz);
        headlightTargetL.position.set(lx + fx * 22 - rx * 1.1, agy + 0.05, lz + fz * 22 - rz * 1.1);
        headlightTargetL.updateMatrixWorld();
        headlightLeft.intensity = activeSeatedVeh.kind === 'moto' ? beamPower * 1.35 : beamPower;

        if (activeSeatedVeh.kind === 'moto') {
          headlightRight.intensity = 0;
        } else {
          headlightRight.position.set(rxPos, agy + lampH, rzPos);
          headlightTargetR.position.set(rxPos + fx * 22 + rx * 1.1, agy + 0.05, rzPos + fz * 22 + rz * 1.1);
          headlightTargetR.updateMatrixWorld();
          headlightRight.intensity = beamPower;
        }

        const keys = keysHeldRef.current;
        const braking = Boolean(keys['KeyS'] || keys['ArrowDown'] || keys['Space'] || touchHeldRef.current.sprintOrBrake);
        const tailPower = braking
          ? 7.5 + nightAmount * 9.0
          : nightAmount > 0.12 || headlightsOn
          ? 2.2 + nightAmount * 5.0
          : 0;
        taillightGlow.position.set(ax - fx * (halfL + 0.45), agy + 0.8, az - fz * (halfL + 0.45));
        taillightGlow.intensity = tailPower;
      } else {
        headlightLeft.intensity = 0;
        headlightRight.intensity = 0;
        taillightGlow.intensity = 0;
      }

      // Snap dynamic red/blue police strobe lights to the closest active siren patrol car
      let bestSirenVeh: Vehicle | null = null;
      let bestSirenDistSq = 90 * 90;
      const pX = lngToX(player.lng);
      const pZ = latToZ(player.lat);
      for (let i = 0; i < vehicles.length; i++) {
        const v = vehicles[i];
        if (!v.sirenOn || v.hp <= 0) continue;
        const dx = lngToX(v.lng) - pX;
        const dz = latToZ(v.lat) - pZ;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestSirenDistSq) {
          bestSirenDistSq = dSq;
          bestSirenVeh = v;
        }
      }
      if (bestSirenVeh) {
        const sx = lngToX(bestSirenVeh.lng);
        const sz = latToZ(bestSirenVeh.lat);
        const sgy = groundHeightAtXZ(sx, sz);
        const flip = Math.sin(timeSec * 14) > 0;
        const strobePower = 10 + nightAmount * 18;
        sirenLightRed.position.set(sx - 0.35, sgy + 2.15, sz);
        sirenLightBlue.position.set(sx + 0.35, sgy + 2.15, sz);
        sirenLightRed.intensity = flip ? strobePower : 0;
        sirenLightBlue.intensity = flip ? 0 : strobePower;
      } else if (sirenLightRed.intensity !== 0 || sirenLightBlue.intensity !== 0) {
        sirenLightRed.intensity = 0;
        sirenLightBlue.intensity = 0;
      }
    };

    // Pre-create all vehicle/ped rigs and compile EVERY shader program once at startup
    // with invariant light counts so boarding/exiting/braking/rain/GPS NEVER trigger a shader compile stall!
    syncEntitiesToScene(0, 0, 0, false, true);
    if (!isSoftwareGl) {
      worldProps.setPrewarmVisibility(true);
      weatherRig.setPrewarmVisibility(true);
      particles3d.setPrewarmVisibility(true);
      renderer.compile(scene, camera);
      worldProps.setPrewarmVisibility(false);
      weatherRig.setPrewarmVisibility(false);
      particles3d.setPrewarmVisibility(false);
    }

    const canvasEl = renderer.domElement;
    const onPointerDown = (e: PointerEvent) => {
      if (phaseRef.current !== 'playing' || mapModalOpenRef.current || docModalOpenRef.current) return;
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

    let vpW = window.innerWidth;
    let vpH = Math.max(1, window.innerHeight);

    const onResize = () => {
      vpW = window.innerWidth;
      vpH = Math.max(1, window.innerHeight);
      camera.aspect = vpW / vpH;
      camera.updateProjectionMatrix();
      renderer.setSize(vpW, vpH);
    };
    window.addEventListener('resize', onResize);

    const _camDesired = new THREE.Vector3();
    const _lookTarget = new THREE.Vector3();
    const _targetWorld = new THREE.Vector3();
    const _projVec = new THREE.Vector3();
    const _camFwd = new THREE.Vector3();
    const _pedDir = new THREE.Vector3();
    const _pxzScratch = { x: 0, z: 0 };
    const _nearbyRingScratch = { x: 0, z: 0 };
    const _talkingCandidates: Array<{ ped: Pedestrian; x: number; y: number; dist: number }> = [];

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let hudSyncAcc = 0;
    let lastCommittedHud: HudSnapshot = INITIAL_HUD;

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
        stepTrafficAI(vehicles, player, 1.0, dt * 0.85, timeSec);
        stepPedestrians(peds, player, vehicles, dt * 0.85);
        const orbitAngle = timeSec * 0.14 + 0.55;
        const rad = 64;
        _targetWorld.set(-14, 6, 0);
        _camDesired.set(Math.cos(orbitAngle) * rad, 22, Math.sin(orbitAngle) * rad);
        camera.position.lerp(_camDesired, Math.min(1, dt * 3));
        camera.lookAt(_targetWorld);
      } else if (phase === 'playing') {
        const modalPaused = mapModalOpenRef.current || docModalOpenRef.current;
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

          let playerVeh = player.vehicleId
            ? vehicles.find((v) => v.id === player.vehicleId) ?? null
            : null;

          if (playerVeh && input.honkJustPressed) {
            audioRef.current.playHorn();
          }

          // Fixed-cap physics substeps prevent tunneling and high-speed oscillation on dt spikes
          const subSteps = Math.max(1, Math.min(3, Math.ceil(simDt / (1 / 60))));
          const subDt = simDt / subSteps;
          const throttle = (input.up ? 1 : 0) - (input.down ? 1 : 0);
          const steer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
          const activeCamYaw = normalizeAngle(chaseCamStateRef.current.yaw + userOrbitOffsetRef.current);

          for (let step = 0; step < subSteps; step++) {
            if (playerVeh) {
              stepVehiclePhysics(
                playerVeh,
                throttle,
                steer,
                input.sprintOrBrake,
                wMods.gripMultiplier,
                subDt,
                CALDAS_URBAN_BOUNDS,
                (skLat: number, skLng: number) => {
                  particles3d.spawn(skLat, skLng, 0, 0, 1.6, 2.2, '#0f172a', 'skid');
                },
                (cLat: number, cLng: number, sev: number) => {
                  if (sev > 0.25) {
                    hitstopTimerRef.current = 0.032;
                    traumaRef.current = Math.min(0.85, traumaRef.current + 0.22 + sev * 0.38);
                  }
                  particles3d.spawnBurst(cLat, cLng, 14, 7.5, '#fbbf24', 'spark', 3.2);
                  audioRef.current.playCrash(sev);
                }
              );
            } else {
              stepPlayerOnFoot(player, input, subDt, CALDAS_URBAN_BOUNDS, activeCamYaw);
            }

            stepTrafficAI(vehicles, player, wMods.gripMultiplier, subDt, timeSec, {
              onNpcHonk: (_v, distToPlayerM) => {
                audioRef.current.playNpcHonk(distToPlayerM);
              },
            });
            stepPedestrians(peds, player, vehicles, subDt);

            resolveCollisions(vehicles, player, peds, subDt, {
              onCrash: (cLat, cLng, sev, involvesPlayer) => {
                // ONLY apply hitstop & camera trauma when the player is directly involved!
                if (involvesPlayer) {
                  hitstopTimerRef.current = 0.036;
                  traumaRef.current = Math.min(0.85, traumaRef.current + 0.26 + sev * 0.38);
                  audioRef.current.playCrash(sev);
                } else {
                  const d = haversineMeters(player, { lat: cLat, lng: cLng });
                  if (d < 45) {
                    audioRef.current.playCrash(sev * Math.max(0.15, 1 - d / 45));
                  }
                }
                particles3d.spawnBurst(cLat, cLng, involvesPlayer ? 16 : 8, 7.5, '#fbbf24', 'spark', 3.2);
              },
              onPedHit: (ped, involvesPlayer) => {
                if (involvesPlayer) {
                  hitstopTimerRef.current = 0.028;
                  traumaRef.current = Math.min(0.7, traumaRef.current + 0.22);
                  audioRef.current.playCrash(0.35);
                }
                particles3d.spawnBurst(ped.lat, ped.lng, 10, 4.5, '#ef4444', 'blood', 2.8);
              },
            });

            // Sync player coordinates AFTER collision resolution so camera & world never lag 1 frame
            if (playerVeh) {
              player.lat = playerVeh.lat;
              player.lng = playerVeh.lng;
              player.heading = playerVeh.heading;
              player.speed = Math.abs(playerVeh.speed);
            }
          }

          if (playerVeh && playerVeh.hp <= 0) {
            particles3d.spawnBurst(playerVeh.lat, playerVeh.lng, 22, 10, '#f97316', 'spark', 4);
            exitVehicle(player, vehicles);
            playerVeh = null;
            vehicleBannerRef.current = null;
            player.hp = Math.max(0, player.hp - 22);
            audioRef.current.playCrash(1.0);
            traumaRef.current = 0.85;
          }

          stepWantedDecay(player, simDt);

          const pursuitRes = stepPolicePursuitAndEscape(player, vehicles, peds, simDt);
          if (pursuitRes.escaped) {
            audioRef.current.playMissionChime(true);
            showToast('¡Escapaste de la policía! +$100', 3.4);
          }

          if (player.wantedLevel >= 1 && !player.wantedEscaping) {
            const desiredPolice = Math.min(6, Math.max(1, player.wantedLevel));
            let policeCount = 0;
            let healthyNearCount = 0;
            let farOrWrecked: Vehicle | null = null;
            for (let i = 0; i < vehicles.length; i++) {
              const v = vehicles[i];
              if (v.kind !== 'police' || v.occupiedBy === 'player') continue;
              policeCount++;
              const dist = haversineMeters(v, player);
              if (v.hp > 0 && dist < 250) {
                healthyNearCount++;
              } else if (!farOrWrecked && (v.hp <= 0 || dist > 290)) {
                farOrWrecked = v;
              }
            }

            if (healthyNearCount < desiredPolice) {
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
              } else if (policeCount < 8) {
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

          const cwp = customWaypointRef.current;
          if (cwp) {
            if (cwp.routePath.length >= 2) {
              cwp.routePath = consumeRouteProgress(cwp.routePath, player);
            }
            if (haversineMeters(player, cwp) <= 18) {
              customWaypointRef.current = null;
              minimapLiveRef.current.customWaypoint = null;
              setCustomWaypointUi(null);
              audioRef.current.playMissionChime(true);
              showToast(`¡Llegaste a ${cwp.label}!`, 3.0);
            }
          }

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

        const activeVeh = player.vehicleId
          ? vehicles.find((v) => v.id === player.vehicleId) ?? null
          : null;
        const focusLat = activeVeh ? activeVeh.lat : player.lat;
        const focusLng = activeVeh ? activeVeh.lng : player.lng;
        const pxz = latLngToMetersXZ(focusLat, focusLng);
        const pgy = groundHeightAtXZ(pxz.x, pxz.z);
        _targetWorld.set(pxz.x, pgy, pxz.z);

        const camOut = stepChaseCamera(chaseCamStateRef.current, {
          targetX: _targetWorld.x,
          targetY: _targetWorld.y,
          targetZ: _targetWorld.z,
          heading: activeVeh ? activeVeh.heading : player.heading,
          speed: activeVeh ? Math.abs(activeVeh.speed) : player.speed,
          lateralSpeed: activeVeh ? activeVeh.lateralSpeed : 0,
          inVehicle: Boolean(activeVeh),
          isMoto: activeVeh?.kind === 'moto',
          preset: cameraPresetRef.current,
          userOrbitOffset: userOrbitOffsetRef.current,
          cameraPitch: cameraPitchRef.current,
          draggingLook: draggingLookRef.current.active,
          trauma: traumaRef.current,
          timeSec,
          dt,
          groundHeightFn: groundHeightAtXZ,
        });

        userOrbitOffsetRef.current = camOut.nextUserOrbitOffset;
        camera.position.set(camOut.camX, camOut.camY, camOut.camZ);
        _lookTarget.set(camOut.lookX, camOut.lookY, camOut.lookZ);
        camera.lookAt(_lookTarget);

        if (Math.abs(camera.fov - camOut.fov) > 0.03) {
          camera.fov = camOut.fov;
          camera.updateProjectionMatrix();
        }
      }

      const { nightAmount, rainAmount } = weatherRig.update(weather, camera.position, _targetWorld, dt);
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
        _nearbyRingScratch.x = lngToX(nearbyVehicle.lng);
        _nearbyRingScratch.z = latToZ(nearbyVehicle.lat);
        nearbyRingXZ = _nearbyRingScratch;
      } else if (nearbyMission) {
        _nearbyRingScratch.x = lngToX(nearbyMission.pickupLng);
        _nearbyRingScratch.z = latToZ(nearbyMission.pickupLat);
        nearbyRingXZ = _nearbyRingScratch;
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

      _pxzScratch.x = lngToX(player.lng);
      _pxzScratch.z = latToZ(player.lat);
      worldProps.updateDynamicMarkers(
        timeSec,
        activeRoute,
        beaconTarget,
        beaconColor,
        nearbyRingXZ,
        nightAmount,
        _pxzScratch,
        rainAmount
      );

      renderer.render(scene, camera);

      const showBubbles = phase === 'playing' && !mapModalOpenRef.current && !docModalOpenRef.current;
      if (showBubbles) {
        camera.getWorldDirection(_camFwd);
        _talkingCandidates.length = 0;

        for (let i = 0; i < peds.length; i++) {
          const ped = peds[i];
          if (!ped.dialogueText || ped.state === 'ko') continue;
          const pedX = lngToX(ped.lng);
          const pedZ = latToZ(ped.lat);
          const dx = pedX - _pxzScratch.x;
          if (dx > 28 || dx < -28) continue;
          const dz = pedZ - _pxzScratch.z;
          if (dz > 28 || dz < -28) continue;
          const distSq = dx * dx + dz * dz;
          if (distSq > 28 * 28) continue;
          const pgy = groundHeightAtXZ(pedX, pedZ);
          _projVec.set(pedX, pgy + 2.38, pedZ);
          _pedDir.subVectors(_projVec, camera.position);
          if (_pedDir.dot(_camFwd) <= 0.5) continue;
          _projVec.project(camera);
          if (_projVec.z > 1) continue;
          const sx = (_projVec.x * 0.5 + 0.5) * vpW;
          const sy = (-_projVec.y * 0.5 + 0.5) * vpH;
          if (sx < 40 || sx > vpW - 40 || sy < 30 || sy > vpH - 40) continue;
          _talkingCandidates.push({ ped, x: sx, y: sy, dist: Math.sqrt(distSq) });
        }

        if (_talkingCandidates.length > 1) {
          _talkingCandidates.sort((a, b) => a.dist - b.dist);
        }
        for (let b = 0; b < 4; b++) {
          const el = speechBubbleRefs.current[b];
          const textEl = speechTextRefs.current[b];
          const roleEl = speechRoleRefs.current[b];
          if (!el || !textEl || !roleEl) continue;
          const item = _talkingCandidates[b];
          if (!item) {
            if (el.style.display !== 'none') el.style.display = 'none';
          } else {
            if (el.style.display !== 'block') el.style.display = 'block';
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
          if (el && el.style.display !== 'none') el.style.display = 'none';
        }
      }

      // Keep GtaMinimap live ref pointed at current mutable state (zero React renders)
      minimapLiveRef.current.player = player;
      minimapLiveRef.current.vehicles = vehicles;
      minimapLiveRef.current.missions = missions;
      minimapLiveRef.current.customWaypoint = customWaypointRef.current;
      minimapLiveRef.current.cameraYaw = chaseCamStateRef.current.yaw;
      minimapLiveRef.current.timeSec = timeSec;

      hudSyncAcc += dt;
      if (hudSyncAcc >= 0.13) {
        hudSyncAcc = 0;
        const playerVeh = player.vehicleId
          ? vehicles.find((v) => v.id === player.vehicleId) ?? null
          : null;
        const activeDest = activeM
          ? activeM.stage === 'to_pickup'
            ? { lat: activeM.pickupLat, lng: activeM.pickupLng }
            : { lat: activeM.targetLat, lng: activeM.targetLng }
          : null;
        const curAlt = Math.round(elevationMetersAtXZ(_pxzScratch.x, _pxzScratch.z));
        const wp = customWaypointRef.current;

        let availCount = 0;
        for (let i = 0; i < missions.length; i++) {
          if (missions[i].status === 'available') availCount++;
        }

        const nextHud: HudSnapshot = {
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
          availableMissionsCount: availCount,
          completedMissionsCount: completedCountRef.current,
          stolenVehiclesCount: stolenCountRef.current,
          weather: weather.next,
          weatherLabel: WEATHER_LABELS[weather.next],
          sectorName: getSectorName(player.lat, player.lng),
          roadName: getRoadNameAtXZ(_pxzScratch.x, _pxzScratch.z),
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
        };

        if (!hudSnapshotsEqual(lastCommittedHud, nextHud)) {
          lastCommittedHud = nextHud;
          setHud(nextHud);
        }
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
      canvasEl.removeEventListener('webglcontextlost', onContextLost);
      canvasEl.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', onResize);

      scene.remove(
        headlightLeft,
        headlightRight,
        headlightTargetL,
        headlightTargetR,
        taillightGlow,
        sirenLightRed,
        sirenLightBlue
      );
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

  const handleToggleMissionBoard = useCallback(() => {
    setMissionBoardOpen((prev) => !prev);
  }, []);

  const handleRestartPlaying = useCallback(() => {
    resetWorld('playing');
  }, [resetWorld]);

  const handleTriggerInteract = useCallback(() => {
    justPressedRef.current.interact = true;
  }, []);

  const handleTriggerMissionKey = useCallback(() => {
    justPressedRef.current.mission = true;
  }, []);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0b0f14]">
      {/* Dedicated Three.js 3D WebGL Viewport */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Pooled Breath-of-the-Wild style NPC Floating Speech Bubbles */}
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

      {hud.phase === 'title' && (
        <TitleOverlay onStart={() => startGame(true)} onOpenMap={handleOpenMap} />
      )}

      <GameHud
        hud={hud}
        missions={missionsUi}
        missionBoardOpen={missionBoardOpen}
        minimapLiveRef={minimapLiveRef}
        onToggleMissionBoard={handleToggleMissionBoard}
        onStartMission={startMissionWithRoute}
        onCycleWeather={handleCycleWeather}
        onCycleCamera={handleCycleCamera}
        onOpenMap={handleOpenMap}
        onOpenDocs={handleOpenDocs}
        onClearWaypoint={handleClearWaypoint}
        onToggleMute={handleToggleMute}
        onPause={togglePause}
        onRestart={handleRestartPlaying}
        onTouchInput={handleTouchInput}
        onTriggerInteract={handleTriggerInteract}
        onTriggerMissionKey={handleTriggerMissionKey}
      />

      <MapPickerModal
        open={mapModalOpen}
        playerPos={{ lat: playerRef.current.lat, lng: playerRef.current.lng }}
        playerHeading={playerRef.current.heading}
        vehicles={vehiclesRef.current}
        missions={missionsUi}
        places={placesUi}
        activeWaypoint={customWaypointUi}
        onClose={() => setMapModalOpen(false)}
        onSelectDestination={handleSelectCustomDestination}
        onClearDestination={handleClearWaypoint}
        onLaunchMission={(missionId) => {
          if (phaseRef.current === 'title') {
            startGame(true);
          }
          startMissionWithRoute(missionId);
        }}
      />

      <DocumentAnalyzerModal
        open={docModalOpen}
        onClose={() => setDocModalOpen(false)}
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
