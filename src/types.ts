export type TriggerMode = "mouth" | "blink" | "voice";

export type Pose = {
  x: number;
  y: number;
  z?: number;
  confidence: number;
};

export type TrackingStatus =
  | "idle"
  | "requesting"
  | "loading-model"
  | "tracking"
  | "lost"
  | "denied"
  | "error";

export type CalibrationProfile = {
  schemaVersion: 6;
  neutral: { x: number; y: number; z?: number };
  range: { left: number; right: number; up: number; down: number };
  sensitivity: { x: number; y: number };
  smoothing: number;
  flip: { x: boolean; y: boolean };
  viewport: {
    zoom: number;
    pan: { x: number; y: number };
    depthEffect: number;
    framing: { x: number; y: number };
  };
  laser: {
    color: string;
    brightness: number;
    durationMs: number;
    width: number;
  };
  balloon: {
    fenceTop: number;
    fenceBottom: number;
    yardDepthFt: number;
    throwerDistanceFt: number;
    fenceHeightFt: number;
    initialScale: number;
    finalScale: number;
    arc: number;
    flightTime: number;
    cadence: number;
    originScatter: number;
    destinationScatter: { x: number; y: number };
  };
  thresholds: {
    mouthFire: number;
    mouthRelease: number;
    blinkFire: number;
    blinkRelease: number;
    blinkHoldMs: number;
  };
  trigger: TriggerMode;
  calibratedAt: number;
};

export type UpgradeId = "lens" | "cooling" | "prism";

export type GameResult = {
  outcome: "won" | "lost";
  levelReached: number;
  totalBalloons: number;
  balloonsFaced: number;
  score: number;
  popped: number;
  dodged: number;
  shots: number;
  accurateShots: number;
  maxCombo: number;
  upgrades: UpgradeId[];
};
