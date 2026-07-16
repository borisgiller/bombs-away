import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { ChevronLeft, Crosshair, Fan, Focus, Heart, Pause, Sparkles, Volume2, VolumeX, Zap } from "lucide-react";
import * as THREE from "three";
import { arcadeAudio } from "../audio";
import { DEFAULT_CONTROL_SETTINGS } from "../controlDefaults";
import { publicUrl } from "../publicUrl";
import type { CalibrationProfile, GameResult, Pose, TrackingStatus, UpgradeId } from "../types";
import { activeLaserDurationMs, balloonEmergenceAt, balloonLaserHitRadius, balloonPosition, balloonScaleAt, campaignLevelDefinition, CAMPAIGN_LEVEL_COUNT, CAMPAIGN_TOTAL_BALLOONS, createCampaignLevel, laserRayOffsets, photoLineScreenPercent, playablePortalPosition, portalScreenPosition, scoreForPop, UPGRADE_DELIVERY_WINDOW_SECONDS, UPGRADE_DRONE_HIT_RADIUS, upgradeDronePosition, upgradeScheduleForLevel, upgradeTier, type BalloonSpec } from "./model";

type BalloonStatus = "pending" | "flashing" | "popped" | "dodged" | "hit";
type PopFrames = readonly [string, string, string];
type ScreenImpact = { x: number; y: number; size: number; color: string; frames: PopFrames };
type ImpactEffect = ScreenImpact & { id: number };
type ActiveBeam = { until: number; hitAny: boolean };

const POP_FRAMES_BY_COLOR: Record<string, PopFrames> = {
  "#ff4f64": [
    publicUrl("assets/backyard-lab/vfx-pop-red-phase-1-v2.png"),
    publicUrl("assets/backyard-lab/vfx-pop-red-phase-2-v2.png"),
    publicUrl("assets/backyard-lab/vfx-pop-red-phase-3-v2.png"),
  ],
  "#42c7d6": [
    publicUrl("assets/backyard-lab/vfx-pop-cyan-phase-1-v2.png"),
    publicUrl("assets/backyard-lab/vfx-pop-cyan-phase-2-v2.png"),
    publicUrl("assets/backyard-lab/vfx-pop-cyan-phase-3-v2.png"),
  ],
  "#ffc83d": [
    publicUrl("assets/backyard-lab/vfx-pop-orange-phase-1-v2.png"),
    publicUrl("assets/backyard-lab/vfx-pop-orange-phase-2-v2.png"),
    publicUrl("assets/backyard-lab/vfx-pop-orange-phase-3-v2.png"),
  ],
  "#9b67e8": [
    publicUrl("assets/backyard-lab/vfx-pop-purple-phase-1-v2.png"),
    publicUrl("assets/backyard-lab/vfx-pop-purple-phase-2-v2.png"),
    publicUrl("assets/backyard-lab/vfx-pop-purple-phase-3-v2.png"),
  ],
  "#55b968": [
    publicUrl("assets/backyard-lab/vfx-pop-green-phase-1-v2.png"),
    publicUrl("assets/backyard-lab/vfx-pop-green-phase-2-v2.png"),
    publicUrl("assets/backyard-lab/vfx-pop-green-phase-3-v2.png"),
  ],
};

const BALLOON_ART_BY_COLOR: Record<string, { src: string; aspect: number }> = {
  "#ff4f64": { src: publicUrl("assets/backyard-lab/balloon-red-incoming-v2.png"), aspect: 441 / 437 },
  "#42c7d6": { src: publicUrl("assets/backyard-lab/balloon-cyan-incoming-v2.png"), aspect: 428 / 423 },
  "#ffc83d": { src: publicUrl("assets/backyard-lab/balloon-orange-incoming-v2.png"), aspect: 422 / 418 },
  "#9b67e8": { src: publicUrl("assets/backyard-lab/balloon-purple-incoming-v2.png"), aspect: 426 / 422 },
  "#55b968": { src: publicUrl("assets/backyard-lab/balloon-green-incoming-v2.png"), aspect: 447 / 441 },
};

type GameScreenProps = {
  pose: Pose;
  controlProfile: CalibrationProfile | null;
  trackingStatus: TrackingStatus;
  fireSignal: number;
  lastTrigger: string | null;
  demoMode: boolean;
  muted: boolean;
  reducedMotion: boolean;
  onMutedChange: (muted: boolean) => void;
  onExit: () => void;
  onResult: (result: GameResult) => void;
  sandboxMode?: boolean;
};

type Hud = {
  lives: number;
  score: number;
  combo: number;
  popped: number;
  dodged: number;
  shots: number;
  accurateShots: number;
  maxCombo: number;
  resolved: number;
  levelResolved: number;
  levelPopped: number;
  levelScore: number;
  upgrades: UpgradeId[];
};

const INITIAL_HUD: Hud = {
  lives: 4,
  score: 0,
  combo: 0,
  popped: 0,
  dodged: 0,
  shots: 0,
  accurateShots: 0,
  maxCombo: 0,
  resolved: 0,
  levelResolved: 0,
  levelPopped: 0,
  levelScore: 0,
  upgrades: [],
};

const UPGRADE_COPY: Record<UpgradeId, { name: string; detail: string; Icon: typeof Focus }> = {
  lens: { name: "Lens upgrade", detail: "Aim assist: larger balloon hit zone", Icon: Focus },
  cooling: { name: "Cooling fan", detail: "Longer sustained beam", Icon: Fan },
  prism: { name: "Prism array", detail: "Wider violet multi-beam", Icon: Sparkles },
};

const UPGRADE_ART: Record<UpgradeId, string> = {
  lens: publicUrl("assets/backyard-lab/upgrade-lens-v1.png"),
  cooling: publicUrl("assets/backyard-lab/upgrade-cooling-fan-v1.png"),
  prism: publicUrl("assets/backyard-lab/upgrade-triple-prism-v1.png"),
};

function colorHue(color: string) {
  const raw = color.trim().replace(/^#/, "");
  const hex = raw.length === 3 ? raw.split("").map((value) => value + value).join("") : raw;
  if (!/^[0-9a-f]{6}$/i.test(hex)) return 350;
  const channels = [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const [r, g, b] = channels;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (delta === 0) return 0;
  const hue = max === r
    ? ((g - b) / delta) % 6
    : max === g
      ? (b - r) / delta + 2
      : (r - g) / delta + 4;
  return (hue * 60 + 360) % 360;
}

export function GameScreen(props: GameScreenProps) {
  const [hud, setHud] = useState(INITIAL_HUD);
  const hudRef = useRef(INITIAL_HUD);
  const [currentLevel, setCurrentLevel] = useState(1);
  const [levelTransition, setLevelTransition] = useState<number | null>(null);
  const transitioningRef = useRef(false);
  const [countdown, setCountdown] = useState(props.sandboxMode ? 0 : 3);
  const [started, setStarted] = useState(Boolean(props.sandboxMode));
  const [hitPulse, setHitPulse] = useState(0);
  const [popMessage, setPopMessage] = useState<string | null>(null);
  const [upgradeToast, setUpgradeToast] = useState<UpgradeId | null>(null);
  const [upgradeDelivery, setUpgradeDelivery] = useState<UpgradeId | null>(null);
  const [missedUpgrade, setMissedUpgrade] = useState<UpgradeId | null>(null);
  const [shotPulse, setShotPulse] = useState(0);
  const [impactEffects, setImpactEffects] = useState<ImpactEffect[]>([]);
  const [demoPose, setDemoPose] = useState<Pose>({ x: 0, y: 0, confidence: 1 });
  const artLayerRef = useRef<HTMLDivElement | null>(null);
  const fenceTopGuideRef = useRef<HTMLDivElement | null>(null);
  const fenceBottomGuideRef = useRef<HTMLDivElement | null>(null);
  const fenceBandRef = useRef<HTMLDivElement | null>(null);
  const targetPoseRef = useRef<Pose>({ x: 0, y: 0, confidence: 1 });
  const renderPoseRef = useRef<Pose>({ x: 0, y: 0, confidence: 1 });
  const finishedRef = useRef(false);
  const lastFeedbackFireRef = useRef(props.fireSignal);
  const lastHitAtRef = useRef(0);
  const impactIdRef = useRef(0);
  // A detected-but-temporarily-lost face keeps the round moving at the last
  // stable pose. This matches the live sandbox and prevents short tracking
  // gaps from making balloon waves appear to stop completely.
  const pausedForTracking = !props.sandboxMode && !props.demoMode &&
    (props.trackingStatus === "denied" || props.trackingStatus === "error");
  const trackingLost = !props.sandboxMode && !props.demoMode &&
    props.trackingStatus !== "tracking" && !pausedForTracking;
  const activePose = props.demoMode ? demoPose : props.pose;
  const viewport = props.controlProfile?.viewport ?? DEFAULT_CONTROL_SETTINGS.viewport;
  const laser = props.controlProfile?.laser ?? DEFAULT_CONTROL_SETTINGS.laser;
  const balloonDynamics = props.controlProfile?.balloon ?? DEFAULT_CONTROL_SETTINGS.balloon;
  const levelDefinition = campaignLevelDefinition(currentLevel);

  const publish = (next: Hud) => {
    hudRef.current = next;
    setHud(next);
  };

  useEffect(() => {
    arcadeAudio.setMuted(props.muted);
  }, [props.muted]);

  useEffect(() => {
    arcadeAudio.playMusic(props.sandboxMode ? campaignLevelDefinition(1).music : levelDefinition.music);
    return () => arcadeAudio.stopMusic();
  }, [levelDefinition.music, props.sandboxMode]);

  useEffect(() => {
    targetPoseRef.current = {
      x: activePose.x,
      y: activePose.y,
      z: activePose.z,
      confidence: activePose.confidence,
    };
  }, [activePose.x, activePose.y, activePose.z, activePose.confidence]);

  useEffect(() => {
    let frame = 0;
    let previous = performance.now();
    const animate = (now: number) => {
      const delta = Math.min(50, now - previous);
      previous = now;
      const smoothing = props.controlProfile?.smoothing ?? DEFAULT_CONTROL_SETTINGS.smoothing;
      const responseMs = props.reducedMotion ? 1 : 24 + smoothing * 180;
      const alpha = 1 - Math.exp(-delta / responseMs);
      const current = renderPoseRef.current;
      const target = targetPoseRef.current;
      current.x += (target.x - current.x) * alpha;
      current.y += (target.y - current.y) * alpha;
      current.z = (current.z ?? 0) + ((target.z ?? 0) - (current.z ?? 0)) * alpha;
      current.confidence = target.confidence;

      if (artLayerRef.current) {
        const imageShiftX = -viewport.framing.x * 50 - current.x * viewport.pan.x * 100 / viewport.zoom;
        const imageShiftY = viewport.framing.y * 50 + current.y * viewport.pan.y * 100 / viewport.zoom;
        artLayerRef.current.style.setProperty("--view-x", `${imageShiftX}%`);
        artLayerRef.current.style.setProperty("--view-y", `${imageShiftY}%`);
      }
      if (props.sandboxMode) {
        // These controls register lines that are already baked into the photo,
        // so project them with the same zoom/pan transform as the photo itself.
        // The old world-space projection multiplied the values by perspective,
        // pushing the ground guide off-screen and making both sliders look dead.
        // CSS translate percentages on the field plate are relative to the
        // zoomed image, not the sandbox container. Project the guides through
        // that same transform so they remain painted onto the photograph.
        const topPercent = photoLineScreenPercent(balloonDynamics.fenceTop, current.y, viewport);
        const bottomPercent = photoLineScreenPercent(balloonDynamics.fenceBottom, current.y, viewport);
        if (fenceTopGuideRef.current) fenceTopGuideRef.current.style.top = `${topPercent}%`;
        if (fenceBottomGuideRef.current) fenceBottomGuideRef.current.style.top = `${bottomPercent}%`;
        if (fenceBandRef.current) {
          fenceBandRef.current.style.top = `${Math.min(topPercent, bottomPercent)}%`;
          fenceBandRef.current.style.height = `${Math.abs(bottomPercent - topPercent)}%`;
        }
      }
      frame = window.requestAnimationFrame(animate);
    };
    frame = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frame);
  }, [balloonDynamics, props.controlProfile?.smoothing, props.reducedMotion, props.sandboxMode, viewport]);

  useEffect(() => {
    if (countdown <= 0) {
      setStarted(true);
      return;
    }
    arcadeAudio.play(countdown === 1 ? "ready" : "tick");
    const timer = window.setTimeout(() => setCountdown((value) => value - 1), 760);
    return () => window.clearTimeout(timer);
  }, [countdown]);

  useEffect(() => {
    if (props.fireSignal === lastFeedbackFireRef.current) return;
    lastFeedbackFireRef.current = props.fireSignal;
    if (finishedRef.current) return;
    arcadeAudio.play("laser");
    setShotPulse((value) => value + 1);
  }, [props.fireSignal]);

  const demoFire = () => {
    if (!props.demoMode || !started || finishedRef.current) return;
    arcadeAudio.play("laser");
    setShotPulse((value) => value + 1);
  };

  const demoPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (!props.demoMode || (event.target as Element).closest("button")) return;
    demoFire();
  };

  const finish = (outcome: "won" | "lost") => {
    if (props.sandboxMode) return;
    if (finishedRef.current) return;
    finishedRef.current = true;
    const final = hudRef.current;
    arcadeAudio.play(outcome === "won" ? "win" : "lose");
    window.setTimeout(() => {
      props.onResult({
        outcome,
        levelReached: currentLevel,
        totalBalloons: CAMPAIGN_TOTAL_BALLOONS,
        balloonsFaced: final.resolved,
        score: final.score,
        popped: final.popped,
        dodged: final.dodged,
        shots: final.shots,
        accurateShots: final.accurateShots,
        maxCombo: final.maxCombo,
        upgrades: final.upgrades,
      });
    }, outcome === "lost" ? 3000 : 900);
  };

  const resolveLevelIfComplete = (next: Hud) => {
    if (props.sandboxMode || transitioningRef.current || next.levelResolved < levelDefinition.balloonCount) return;
    if (currentLevel >= CAMPAIGN_LEVEL_COUNT) {
      finish("won");
      return;
    }
    transitioningRef.current = true;
    setLevelTransition(currentLevel);
    arcadeAudio.announce(`Level ${currentLevel} complete!`);
  };

  useEffect(() => {
    if (levelTransition === null) return;
    const timer = window.setTimeout(() => {
      const next = { ...hudRef.current, lives: 4, combo: 0, levelResolved: 0, levelPopped: 0, levelScore: 0 };
      publish(next);
      lastHitAtRef.current = 0;
      setUpgradeDelivery(null);
      setCurrentLevel(levelTransition + 1);
      setLevelTransition(null);
      transitioningRef.current = false;
    }, 2400);
    return () => window.clearTimeout(timer);
  }, [levelTransition]);

  const onPop = (impact: ScreenImpact) => {
    const effect = { ...impact, id: impactIdRef.current++ };
    setImpactEffects((current) => [...current.slice(-5), effect]);
    window.setTimeout(() => setImpactEffects((current) => current.filter((item) => item.id !== effect.id)), 760);
    if (props.sandboxMode) {
      arcadeAudio.play("pop");
      setPopMessage("CALIBRATION HIT");
      window.setTimeout(() => setPopMessage(null), 520);
      return;
    }
    if (transitioningRef.current) return;
    const current = hudRef.current;
    const combo = current.combo + 1;
    const points = scoreForPop(combo);
    const next = {
      ...current,
      combo,
      maxCombo: Math.max(current.maxCombo, combo),
      popped: current.popped + 1,
      resolved: current.resolved + 1,
      levelResolved: current.levelResolved + 1,
      levelPopped: current.levelPopped + 1,
      levelScore: current.levelScore + points,
      score: current.score + points,
    };
    publish(next);
    arcadeAudio.play("pop");
    setPopMessage(combo >= 2 ? `+${points} · x${Math.min(combo, 5)} streak` : `+${points} intercept`);
    window.setTimeout(() => setPopMessage(null), 520);
    if (combo === 3 || combo === 5 || combo === 8) arcadeAudio.announce(combo >= 5 ? "Awesome!" : "Nice shot!");
    resolveLevelIfComplete(next);
  };

  const onDodge = () => {
    if (props.sandboxMode) return;
    if (transitioningRef.current) return;
    const current = hudRef.current;
    const next = { ...current, dodged: current.dodged + 1, resolved: current.resolved + 1, levelResolved: current.levelResolved + 1 };
    publish(next);
    resolveLevelIfComplete(next);
  };

  const onHit = () => {
    if (props.sandboxMode) {
      // Keep the live flight preview visible. The dedicated preview button
      // still lets an admin inspect the soaked-screen hit treatment.
      return;
    }
    if (transitioningRef.current) return;
    const current = hudRef.current;
    const now = performance.now();
    if (now - lastHitAtRef.current < 3000) {
      const next = { ...current, resolved: current.resolved + 1, levelResolved: current.levelResolved + 1 };
      publish(next);
      resolveLevelIfComplete(next);
      return;
    }
    lastHitAtRef.current = now;
    const next = { ...current, lives: current.lives - 1, combo: 0, resolved: current.resolved + 1, levelResolved: current.levelResolved + 1 };
    publish(next);
    setHitPulse((value) => value + 1);
    arcadeAudio.play("splash");
    if (next.lives <= 0) finish("lost");
    else resolveLevelIfComplete(next);
  };

  const onShot = (accurate: boolean) => {
    if (props.sandboxMode) return;
    const current = hudRef.current;
    publish({
      ...current,
      shots: current.shots + 1,
      accurateShots: current.accurateShots + (accurate ? 1 : 0),
    });
  };

  const onUpgrade = (upgrade: UpgradeId) => {
    if (props.sandboxMode) return;
    const current = hudRef.current;
    publish({ ...current, upgrades: [...current.upgrades, upgrade] });
    setUpgradeDelivery((active) => active === upgrade ? null : active);
    setUpgradeToast(upgrade);
    window.setTimeout(() => setUpgradeToast(null), 2200);
    arcadeAudio.play("upgrade");
    arcadeAudio.announce(`${UPGRADE_COPY[upgrade].name} tier ${upgradeTier(current.upgrades, upgrade) + 1}. ${UPGRADE_COPY[upgrade].detail}`);
  };

  const onUpgradeAvailable = (upgrade: UpgradeId) => {
    if (props.sandboxMode) return;
    setMissedUpgrade(null);
    setUpgradeDelivery(upgrade);
  };

  const onUpgradeExpired = (upgrade: UpgradeId) => {
    setUpgradeDelivery((active) => active === upgrade ? null : active);
    if (props.sandboxMode) return;
    setMissedUpgrade(upgrade);
    window.setTimeout(() => setMissedUpgrade((active) => active === upgrade ? null : active), 1800);
  };

  const pointerMove = (event: React.PointerEvent<HTMLElement>) => {
    if (!props.demoMode) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    setDemoPose({
      x: ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      y: -(((event.clientY - bounds.top) / bounds.height) * 2 - 1),
      confidence: 1,
    });
  };

  const accuracy = hud.shots ? Math.round((hud.accurateShots / hud.shots) * 100) : 100;
  const currentUpgrade = upgradeToast ? UPGRADE_COPY[upgradeToast] : null;
  const lensTier = upgradeTier(hud.upgrades, "lens");
  const coolingTier = upgradeTier(hud.upgrades, "cooling");
  const prismTier = upgradeTier(hud.upgrades, "prism");
  const beamOffsets = laserRayOffsets(prismTier);
  const beamColor = prismTier > 0 ? "#a66cff" : laser.color;
  const levelClearLabel = hud.levelPopped === levelDefinition.balloonCount && hud.lives === 4
    ? "Perfect defense!"
    : hud.levelPopped >= Math.ceil(levelDefinition.balloonCount * 0.7)
      ? "Lab legends!"
      : hud.levelPopped > 0
        ? "Yard secured!"
        : "Round survived!";

  return (
    <main
      className={`game-screen ${props.reducedMotion ? "reduced-motion" : ""} ${props.sandboxMode ? "game-screen--sandbox" : ""} ${props.demoMode ? "game-screen--demo" : ""}`}
      onPointerMove={pointerMove}
      onPointerDownCapture={props.demoMode ? demoPointerDown : undefined}
    >
      <div
        ref={artLayerRef}
        className="game-art-layer"
        aria-hidden="true"
        style={{
          "--view-x": `${-viewport.framing.x * 50}%`,
          "--view-y": `${viewport.framing.y * 50}%`,
          "--view-zoom": `${viewport.zoom * 100}%`,
        } as CSSProperties}
      >
        <img className="game-field-plate" src={publicUrl("assets/backyard-lab/gameplay-field-v1.png")} alt="" />
      </div>
      <DomGameWorld
        key={props.sandboxMode ? "sandbox-world" : `campaign-level-${currentLevel}`}
        levelNumber={currentLevel}
        poseRef={renderPoseRef}
        viewport={viewport}
        laser={laser}
        balloon={balloonDynamics}
        fireSignal={shotPulse}
        upgrades={hud.upgrades}
        reducedMotion={props.reducedMotion}
        onPop={onPop}
        onDodge={onDodge}
        onHit={onHit}
        onShot={onShot}
        onUpgrade={onUpgrade}
        onUpgradeAvailable={onUpgradeAvailable}
        onUpgradeExpired={onUpgradeExpired}
        sandboxMode={Boolean(props.sandboxMode)}
      />

      <img
        key={`rig-${shotPulse}`}
        className={shotPulse ? "first-person-laser first-person-laser--firing" : "first-person-laser"}
        src={publicUrl("assets/backyard-lab/first-person-laser-v1.png")}
        alt=""
        aria-hidden="true"
      />
      <div className="game-vignette" />
      {props.sandboxMode && <div ref={fenceBandRef} className="sandbox-fence-band" aria-hidden="true" />}
      {props.sandboxMode && <div ref={fenceTopGuideRef} className="sandbox-fence-guide sandbox-fence-guide--top"><span>Fence mask · balloon appears above</span></div>}
      {props.sandboxMode && <div ref={fenceBottomGuideRef} className="sandbox-fence-guide sandbox-fence-guide--bottom"><span>Ground line · hidden launch</span></div>}
      {!props.sandboxMode && <div className="hud hud-top">
        <button className="hud-button" onClick={(event) => { event.stopPropagation(); props.onExit(); }} aria-label="Exit to main menu"><ChevronLeft /></button>
        <div className="level-badge"><small>Level</small><strong>{currentLevel}<span>/{CAMPAIGN_LEVEL_COUNT}</span></strong></div>
        <div className="lives" aria-label={`${hud.lives} lives remaining`}>
          {[0, 1, 2, 3].map((heart) => <Heart key={heart} className={heart < hud.lives ? "heart-active" : "heart-lost"} fill="currentColor" />)}
        </div>
        <div className="wave-progress">
          <span><b>{levelDefinition.name}</b> · Balloon {Math.min(levelDefinition.balloonCount, hud.levelResolved + 1)} / {levelDefinition.balloonCount}</span>
          <div><i style={{ width: `${(hud.levelResolved / levelDefinition.balloonCount) * 100}%` }} /></div>
        </div>
        <div className="score-block"><span>Score</span><strong>{hud.score.toLocaleString()}</strong>{hud.combo >= 2 && <em key={hud.combo}>×{Math.min(hud.combo, 5)} streak</em>}</div>
        <button className="hud-button" onClick={(event) => { event.stopPropagation(); props.onMutedChange(!props.muted); }} aria-label={props.muted ? "Unmute" : "Mute"}>{props.muted ? <VolumeX /> : <Volume2 />}</button>
      </div>}

      <div
        className={`crosshair ${popMessage ? "crosshair--hit" : ""} ${lensTier > 0 ? "crosshair--lens" : ""}`}
        style={{ "--lens-tier": lensTier } as CSSProperties}
        aria-hidden="true"
      >
        {lensTier > 0 && <span className="crosshair-lens-field" />}
        <span className="crosshair-ring" /><span className="crosshair-dot" />
        <i className="crosshair-tick tick-a" /><i className="crosshair-tick tick-b" /><i className="crosshair-tick tick-c" /><i className="crosshair-tick tick-d" />
        {lensTier > 0 && <small className="crosshair-lens-label">LENS ×{lensTier} · WIDER LOCK</small>}
      </div>

      {shotPulse > 0 && (
        <div
          key={`beam-${shotPulse}`}
          className={prismTier > 0 ? "laser-beam-cluster laser-beam-cluster--triple" : "laser-beam-cluster"}
          style={{
            "--beam-color": beamColor,
            "--beam-brightness": laser.brightness,
            "--beam-duration": `${activeLaserDurationMs(laser, prismTier, coolingTier)}ms`,
            // Preserve the mapped collision window while keeping a base
            // shot visible long enough to read on Chrome/GPU compositor paths.
            "--beam-visual-duration": `${Math.max(900, activeLaserDurationMs(laser, prismTier, coolingTier))}ms`,
            "--beam-width": laser.width,
            "--beam-image-scale": 0.333 * laser.width,
            "--beam-hue-shift": `${colorHue(beamColor) - 350}deg`,
          } as CSSProperties}
          aria-hidden="true"
        >
          {beamOffsets.flatMap((offset) => [
            <img key={`glow-${offset}`} className="laser-beam-glow" style={{ "--beam-offset": `${offset * 61.2}vw` } as CSSProperties} src={publicUrl("assets/backyard-lab/laser-beam-additive-alpha-v2.png")} alt="" />,
            <img key={`dodge-${offset}`} className="laser-beam-dodge" style={{ "--beam-offset": `${offset * 61.2}vw` } as CSSProperties} src={publicUrl("assets/backyard-lab/laser-beam-additive-alpha-v2.png")} alt="" />,
          ])}
        </div>
      )}

      {impactEffects.map((impact) => (
        <div
          key={`screen-impact-${impact.id}`}
          className="screen-balloon-impact"
          style={{
            left: `${(impact.x + 1) * 50}%`,
            top: `${(1 - impact.y) * 50}%`,
            width: `${impact.size}vmin`,
            height: `${impact.size}vmin`,
            "--impact-color": impact.color,
          } as CSSProperties}
          aria-hidden="true"
        >
          <span />
          {impact.frames.map((src, frameIndex) => (
            <img
              key={src}
              className={`screen-balloon-impact__frame screen-balloon-impact__frame--${frameIndex + 1}`}
              src={src}
              alt=""
            />
          ))}
        </div>
      ))}

      {!props.sandboxMode && <div className="hud hud-bottom">
        <div className="trigger-chip"><Zap fill="currentColor" /><span>{props.demoMode ? "Click" : props.lastTrigger ?? "Ready"}</span></div>
        <div className="upgrade-tray">
          {(["lens", "cooling", "prism"] as UpgradeId[]).map((id) => {
            const data = UPGRADE_COPY[id];
            const tier = upgradeTier(hud.upgrades, id);
            return <div key={id} role="img" aria-label={`${data.name}${tier ? ` tier ${tier}` : ", not installed"}`} className={tier > 0 ? "upgrade-slot unlocked" : "upgrade-slot"} title={`${data.name}${tier ? ` tier ${tier}` : ""}`}><img src={UPGRADE_ART[id]} alt="" />{tier > 0 && <b>×{tier}</b>}</div>;
          })}
        </div>
        <div className="accuracy"><Crosshair /><span><strong>{accuracy}%</strong> accuracy</span></div>
      </div>}

      {countdown > 0 && <div className="countdown"><span>Level {currentLevel} · {levelDefinition.name}</span><strong key={`countdown-${countdown}`}>{countdown}</strong><b>{levelDefinition.balloonCount} balloons incoming</b><small>Move the world under the center sight · {props.demoMode ? "click" : "use your trigger"} to fire</small></div>}
      {levelTransition !== null && <div className="level-transition" role="status" aria-live="polite">
        <small>Level {levelTransition} clear · {campaignLevelDefinition(levelTransition).name}</small>
        <strong>{levelClearLabel}</strong>
        <div className="level-transition-stats"><span><b>{hud.levelPopped}/{levelDefinition.balloonCount}</b> intercepted</span><span><b>+{hud.levelScore.toLocaleString()}</b> points</span><span><b>{hud.lives}/4</b> shield</span></div>
        <span>Next: {campaignLevelDefinition(levelTransition + 1).name} · {campaignLevelDefinition(levelTransition + 1).balloonCount} balloons</span><i />
      </div>}
      {pausedForTracking && started && <div className="tracking-pause"><Pause /><strong>Camera starting</strong><span>Hold your face in view while the tracker locks on</span></div>}
      {trackingLost && started && <div className="tracking-warning" role="status"><b>Tracking lost</b><span>Balloons continue · move back into view</span></div>}
      {popMessage && <div className="pop-message" role="status" aria-live="polite" key={`${popMessage}-${hud.popped}`}>{popMessage}</div>}
      {upgradeDelivery && <div className="upgrade-delivery-alert" role="status" aria-live="polite" key={upgradeDelivery}>
        <img src={UPGRADE_ART[upgradeDelivery]} alt="" />
        <span><small>Upgrade drone · 10 seconds</small><strong>Shoot the drone</strong><em>{UPGRADE_COPY[upgradeDelivery].name} payload</em><i /></span>
      </div>}
      {currentUpgrade && <div className="upgrade-toast"><currentUpgrade.Icon /><span><small>Tier {upgradeTier(hud.upgrades, upgradeToast!)} installed</small><strong>{currentUpgrade.name}</strong><em>{currentUpgrade.detail}</em></span></div>}
      {missedUpgrade && <div className="upgrade-missed-toast" role="status"><strong>Delivery missed</strong><span>{UPGRADE_COPY[missedUpgrade].name} will return later</span></div>}
      {hitPulse > 0 && <div className="camera-hit" key={`camera-hit-${hitPulse}`} aria-hidden="true"><img src={publicUrl("assets/backyard-lab/missed-balloon-screen-splash-v1.png")} alt="" /></div>}
      {!props.sandboxMode && <span className="sr-only" aria-live="assertive">{hitPulse > 0 ? `Direct hit. ${hud.lives} shield charges remaining.` : ""}</span>}
      {props.sandboxMode && <div className="sandbox-ribbon"><strong>Live gameplay sandbox</strong><span>Endless balloons Â· no score Â· no lives</span></div>}
      {props.sandboxMode && <button className="sandbox-hit-preview" type="button" onClick={(event) => { event.stopPropagation(); onHit(); }}>Preview soaked screen</button>}
      {props.sandboxMode && <button className="sandbox-hit-preview sandbox-pop-preview" type="button" onClick={(event) => { event.stopPropagation(); onPop({ x: 0.42, y: 0.18, size: 20, color: "#ff4f64", frames: POP_FRAMES_BY_COLOR["#ff4f64"] }); }}>Preview pop FX</button>}
      {props.sandboxMode && <button className="sandbox-hit-preview sandbox-laser-preview" type="button" onClick={(event) => { event.stopPropagation(); arcadeAudio.play("laser"); setShotPulse((value) => value + 1); }}>Test laser</button>}
      {props.demoMode && <div className="demo-ribbon">Pointer demo · move to steer the view · click to fire</div>}
    </main>
  );
}

type DomWorldProps = {
  levelNumber: number;
  poseRef: React.MutableRefObject<Pose>;
  viewport: CalibrationProfile["viewport"];
  laser: CalibrationProfile["laser"];
  balloon: CalibrationProfile["balloon"];
  fireSignal: number;
  upgrades: UpgradeId[];
  reducedMotion: boolean;
  onPop: (impact: ScreenImpact) => void;
  onDodge: () => void;
  onHit: () => void;
  onShot: (accurate: boolean) => void;
  onUpgrade: (id: UpgradeId) => void;
  onUpgradeAvailable: (id: UpgradeId) => void;
  onUpgradeExpired: (id: UpgradeId) => void;
  sandboxMode: boolean;
};

function DomGameWorld(props: DomWorldProps) {
  const level = useMemo(
    () => createCampaignLevel(props.sandboxMode ? 4 : props.levelNumber, 4242 + props.levelNumber * 101, props.viewport, props.balloon),
    [props.balloon, props.levelNumber, props.sandboxMode, props.viewport],
  );
  const deliveries = useMemo(() => props.sandboxMode ? [] : upgradeScheduleForLevel(props.levelNumber), [props.levelNumber, props.sandboxMode]);
  const imageRefs = useRef<Array<HTMLImageElement | null>>([]);
  const droneRefs = useRef<Array<HTMLDivElement | null>>([]);
  const announcedDronesRef = useRef(new Set<number>());
  const claimedDronesRef = useRef(new Set<number>());
  const statusRef = useRef<BalloonStatus[]>(level.map(() => "pending"));
  const elapsedRef = useRef(0);
  const activeBeamRef = useRef<ActiveBeam | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    statusRef.current = level.map(() => "pending");
    elapsedRef.current = 0;
    activeBeamRef.current = null;
    announcedDronesRef.current.clear();
    claimedDronesRef.current.clear();
    imageRefs.current.forEach((image) => { if (image) image.hidden = true; });
  }, [deliveries, level]);

  useEffect(() => {
    if (!props.fireSignal) return;
    const prior = activeBeamRef.current;
    if (prior) props.onShot(prior.hitAny);
    activeBeamRef.current = {
      until: elapsedRef.current + activeLaserDurationMs(props.laser, upgradeTier(props.upgrades, "prism"), upgradeTier(props.upgrades, "cooling")) / 1000,
      hitAny: false,
    };
    // Props are mirrored into propsRef for the animation loop; only a new fire
    // event should open a fresh beam window.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.fireSignal]);

  useEffect(() => {
    let frame = 0;
    let lastTick = performance.now();
    const animate = (tick: number) => {
      const current = propsRef.current;
      elapsedRef.current += Math.min(Math.max(0, (tick - lastTick) / 1000), 1);
      lastTick = tick;
      let now = elapsedRef.current;
      const final = level[level.length - 1];
      if (current.sandboxMode && now > final.spawnAt + final.duration + 1.2) {
        elapsedRef.current = 0;
        now = 0;
        statusRef.current = level.map(() => "pending");
      }

      const screenPositions = new Array<{ x: number; y: number; radius: number } | null>(level.length).fill(null);
      const dronePositions = new Array<{ x: number; y: number } | null>(deliveries.length).fill(null);
      level.forEach((spec, index) => {
        const image = imageRefs.current[index];
        if (!image) return;
        if (statusRef.current[index] !== "pending" || now < spec.spawnAt) {
          image.hidden = true;
          return;
        }
        const end = spec.spawnAt + spec.duration;
        if (now >= end) {
          image.hidden = true;
          const impact = playablePortalPosition(portalScreenPosition({ x: spec.targetX, y: spec.targetY, z: 6.5 }, current.poseRef.current, current.viewport));
          statusRef.current[index] = Math.hypot(impact.x, impact.y) < 0.34 ? "hit" : "dodged";
          if (statusRef.current[index] === "hit") current.onHit();
          else current.onDodge();
          return;
        }
        const progress = Math.max(0, Math.min(1, (now - spec.spawnAt) / spec.duration));
        if (progress < balloonEmergenceAt(spec)) {
          image.hidden = true;
          return;
        }
        const position = playablePortalPosition(portalScreenPosition(balloonPosition(spec, now), current.poseRef.current, current.viewport));
        const size = balloonScaleAt(spec, now);
        const diameterVmin = Math.max(3.2, Math.min(19, spec.scale * size * 14));
        const wobble = current.reducedMotion ? 0 : Math.sin(now * 7.4 + index) * 0.055;
        image.hidden = false;
        image.style.left = `${(position.x + 1) * 50}%`;
        image.style.top = `${(1 - position.y) * 50}%`;
        image.style.width = `${diameterVmin}vmin`;
        image.style.transform = `translate(-50%,-50%) rotate(${wobble * 18}deg) scale(${1 + wobble},${1 - wobble * .7})`;
        image.style.zIndex = String(4 + Math.round(progress * 4));
        screenPositions[index] = { x: position.x, y: position.y, radius: diameterVmin / 100 + upgradeTier(current.upgrades, "lens") * 0.06 };
      });

      deliveries.forEach((delivery, index) => {
        const drone = droneRefs.current[index];
        if (!drone || claimedDronesRef.current.has(index)) return;
        const prior = level[delivery.afterBalloon - 1];
        const showAt = prior.spawnAt + prior.duration + 0.35;
        if (now < showAt || now > showAt + 10) {
          drone.hidden = true;
          if (now > showAt + 10) {
            claimedDronesRef.current.add(index);
            current.onUpgradeExpired(delivery.id);
          }
          return;
        }
        if (!announcedDronesRef.current.has(index)) {
          announcedDronesRef.current.add(index);
          current.onUpgradeAvailable(delivery.id);
        }
        const position = playablePortalPosition(portalScreenPosition(upgradeDronePosition(delivery.id, now, showAt), current.poseRef.current, current.viewport));
        drone.hidden = false;
        drone.style.left = `${(position.x + 1) * 50}%`;
        drone.style.top = `${(1 - position.y) * 50}%`;
        drone.style.transform = `translate(-50%,-50%) rotate(${Math.sin(now * 1.7 + index) * 3}deg)`;
        dronePositions[index] = { x: position.x, y: position.y };
      });

      const beam = activeBeamRef.current;
      if (beam && now >= beam.until) {
        current.onShot(beam.hitAny);
        activeBeamRef.current = null;
      } else if (beam && !beam.hitAny) {
        const droneHit = dronePositions.findIndex((position) => position && Math.hypot(position.x, position.y) <= 0.18);
        if (droneHit >= 0) {
          claimedDronesRef.current.add(droneHit);
          const drone = droneRefs.current[droneHit];
          if (drone) drone.hidden = true;
          current.onUpgrade(deliveries[droneHit].id);
          beam.hitAny = true;
        }
        let chosen = -1;
        let distance = Number.POSITIVE_INFINITY;
        screenPositions.forEach((position, index) => {
          if (!position) return;
          const nextDistance = Math.hypot(position.x, position.y);
          if (nextDistance <= position.radius && nextDistance < distance) {
            chosen = index;
            distance = nextDistance;
          }
        });
        if (!beam.hitAny && chosen >= 0) {
          const spec = level[chosen];
          const position = screenPositions[chosen]!;
          statusRef.current[chosen] = "popped";
          const image = imageRefs.current[chosen];
          if (image) image.hidden = true;
          current.onPop({
            x: position.x,
            y: position.y,
            size: Math.max(9, Math.min(34, position.radius * 150)),
            color: spec.color,
            frames: POP_FRAMES_BY_COLOR[spec.color] ?? POP_FRAMES_BY_COLOR["#ff4f64"],
          });
          beam.hitAny = true;
        }
      }
      frame = window.requestAnimationFrame(animate);
    };
    frame = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frame);
  }, [deliveries, level]);

  return (
    <div className="dom-balloon-world" aria-hidden="true">
      {level.map((spec, index) => {
        const art = BALLOON_ART_BY_COLOR[spec.color] ?? BALLOON_ART_BY_COLOR["#ff4f64"];
        return <img key={spec.id} ref={(image) => { imageRefs.current[index] = image; }} src={art.src} alt="" hidden />;
      })}
      {deliveries.map((delivery, index) => (
        <div className="dom-upgrade-drone" key={delivery.key} ref={(node) => { droneRefs.current[index] = node; }} hidden>
          <img src={publicUrl("assets/backyard-lab/upgrade-delivery-drone-v1.png")} alt="" />
          <img className="dom-upgrade-drone__payload" src={UPGRADE_ART[delivery.id]} alt="" />
        </div>
      ))}
    </div>
  );
}

type WorldProps = {
  levelNumber: number;
  poseRef: React.MutableRefObject<Pose>;
  viewport: CalibrationProfile["viewport"];
  laser: CalibrationProfile["laser"];
  balloon: CalibrationProfile["balloon"];
  fireSignal: number;
  upgrades: UpgradeId[];
  reducedMotion: boolean;
  onPop: (impact: ScreenImpact) => void;
  onDodge: () => void;
  onHit: () => void;
  onShot: (accurate: boolean) => void;
  onUpgrade: (id: UpgradeId) => void;
  onUpgradeAvailable: (id: UpgradeId) => void;
  onUpgradeExpired: (id: UpgradeId) => void;
  sandboxMode: boolean;
};

export function LegacyGameWorld(props: WorldProps) {
  const level = useMemo(
    () => createCampaignLevel(props.sandboxMode ? 4 : props.levelNumber, 4242 + props.levelNumber * 101, props.viewport, props.balloon),
    [props.balloon, props.levelNumber, props.sandboxMode, props.viewport],
  );
  const deliveries = useMemo(
    () => props.sandboxMode ? [] : upgradeScheduleForLevel(props.levelNumber),
    [props.levelNumber, props.sandboxMode],
  );
  const elapsedRef = useRef(0);
  const lastWorldTickRef = useRef(performance.now());
  const statusRef = useRef<BalloonStatus[]>(level.map(() => "pending"));
  const meshRefs = useRef<Array<THREE.Sprite | null>>(level.map(() => null));
  const upgradeRefs = useRef<Record<string, THREE.Group | null>>({});
  const claimedUpgradesRef = useRef(new Set<string>());
  const { camera, invalidate } = useThree();
  const upgradesRef = useRef(props.upgrades);
  const activeBeamRef = useRef<ActiveBeam | null>(null);
  const raycasterRef = useRef(new THREE.Raycaster());
  const pointRef = useRef(new THREE.Vector3());
  const scaleRef = useRef(new THREE.Vector3());
  const popTimersRef = useRef<number[]>([]);

  useEffect(() => { upgradesRef.current = props.upgrades; }, [props.upgrades]);
  useEffect(() => {
    let frame = 0;
    const keepAlive = () => {
      invalidate();
      frame = window.requestAnimationFrame(keepAlive);
    };
    frame = window.requestAnimationFrame(keepAlive);
    return () => window.cancelAnimationFrame(frame);
  }, [invalidate]);
  useEffect(() => () => popTimersRef.current.forEach((timer) => window.clearTimeout(timer)), []);
  useEffect(() => {
    elapsedRef.current = 0;
    lastWorldTickRef.current = performance.now();
    statusRef.current = level.map(() => "pending");
    claimedUpgradesRef.current.clear();
    activeBeamRef.current = null;
    popTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    popTimersRef.current = [];
    meshRefs.current.forEach((mesh) => { if (mesh) mesh.visible = false; });
  }, [level, props.sandboxMode]);

  useEffect(() => {
    if (!props.fireSignal) return;
    const prior = activeBeamRef.current;
    if (prior) props.onShot(prior.hitAny);
    const prismTier = upgradeTier(upgradesRef.current, "prism");
    const coolingTier = upgradeTier(upgradesRef.current, "cooling");
    activeBeamRef.current = {
      until: elapsedRef.current + activeLaserDurationMs(props.laser, prismTier, coolingTier) / 1000,
      hitAny: false,
    };
    // The fire signal is the event boundary; callback/profile renders must not
    // restart an already-active beam.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.fireSignal]);

  useFrame((_, delta) => {
    const tick = performance.now();
    // R3F's delta can be heavily throttled by Chrome while MediaPipe, audio,
    // or a compositor transition is busy. The former 50 ms cap made the game
    // clock run at a fraction of real time and looked like later waves had
    // stopped. Use wall time as a floor, with a one-second safety cap so a
    // restored background tab cannot skip an entire round in one frame.
    const wallDelta = Math.max(0, (tick - lastWorldTickRef.current) / 1000);
    lastWorldTickRef.current = tick;
    elapsedRef.current += Math.min(Math.max(delta, wallDelta), 1);
    if (props.sandboxMode) {
      const finalBalloon = level[level.length - 1];
      if (elapsedRef.current > finalBalloon.spawnAt + finalBalloon.duration + 1.2) {
        elapsedRef.current = 0;
        statusRef.current = level.map(() => "pending");
        meshRefs.current.forEach((mesh) => { if (mesh) mesh.visible = false; });
      }
    }

    const now = elapsedRef.current;
    const activeBeam = activeBeamRef.current;
    if (!activeBeam) return;
    if (now >= activeBeam.until) {
      props.onShot(activeBeam.hitAny);
      activeBeamRef.current = null;
      return;
    }
    const offsets = laserRayOffsets(upgradeTier(upgradesRef.current, "prism"));
    const raycaster = raycasterRef.current;
    const point = pointRef.current;
    const worldScale = scaleRef.current;

    for (const offset of offsets) {
      raycaster.setFromCamera(new THREE.Vector2(offset, 0), camera);

      for (const upgrade of deliveries) {
        if (claimedUpgradesRef.current.has(upgrade.key)) continue;
        const group = upgradeRefs.current[upgrade.key];
        if (!group?.visible) continue;
        group.getWorldPosition(point);
        if (raycaster.ray.distanceToPoint(point) < UPGRADE_DRONE_HIT_RADIUS) {
          claimedUpgradesRef.current.add(upgrade.key);
          group.visible = false;
          props.onUpgrade(upgrade.id);
          activeBeam.hitAny = true;
        }
      }

      let chosen = -1;
      let chosenDistance = Number.POSITIVE_INFINITY;
      for (let index = 0; index < level.length; index += 1) {
        if (statusRef.current[index] !== "pending") continue;
        const spec = level[index];
        if (now < spec.spawnAt || now > spec.spawnAt + spec.duration) continue;
        const mesh = meshRefs.current[index];
        if (!mesh?.visible) continue;
        mesh.getWorldPosition(point);
        mesh.getWorldScale(worldScale);
        const threshold = balloonLaserHitRadius(
          Math.max(worldScale.x, worldScale.y, worldScale.z),
          upgradeTier(upgradesRef.current, "lens"),
        );
        const rayDistance = raycaster.ray.distanceToPoint(point);
        const cameraDistance = camera.position.distanceTo(point);
        if (rayDistance <= threshold && cameraDistance < chosenDistance) {
          chosen = index;
          chosenDistance = cameraDistance;
        }
      }

      if (chosen >= 0) {
        const mesh = meshRefs.current[chosen];
        if (mesh) {
          mesh.getWorldPosition(point);
          const chosenSpec = level[chosen];
          const perspective = camera as THREE.PerspectiveCamera;
          const projected = point.clone().project(camera);
          mesh.getWorldScale(worldScale);
          const distance = Math.max(0.2, camera.position.distanceTo(point));
          const radiusNdc = Math.max(worldScale.x, worldScale.y) /
            (distance * Math.tan(THREE.MathUtils.degToRad(perspective.fov * 0.5)));
          const impact: ScreenImpact = {
            x: THREE.MathUtils.clamp(projected.x, -1, 1),
            y: THREE.MathUtils.clamp(projected.y, -1, 1),
            size: THREE.MathUtils.clamp(radiusNdc * 150, 9, 34),
            color: chosenSpec.color,
            frames: POP_FRAMES_BY_COLOR[chosenSpec.color] ?? POP_FRAMES_BY_COLOR["#ff4f64"],
          };
          statusRef.current[chosen] = "flashing";
          props.onPop(impact);
          const hitScale = mesh.scale.clone();
          mesh.scale.set(hitScale.x * 1.12, hitScale.y * 0.58, hitScale.z * 0.82);
          window.requestAnimationFrame(() => {
            if (statusRef.current[chosen] !== "flashing") return;
            mesh.scale.set(hitScale.x * 0.52, hitScale.y * 0.88, hitScale.z * 0.58);
          });
          const timer = window.setTimeout(() => {
            if (statusRef.current[chosen] !== "flashing") return;
            mesh.visible = false;
            statusRef.current[chosen] = "popped";
          }, 66);
          popTimersRef.current.push(timer);
        }
        activeBeam.hitAny = true;
      }
    }
  });

  return (
    <>
      <fog attach="fog" args={["#9fc8d2", 24, 58]} />
      <hemisphereLight args={["#d9f3ff", "#48643f", 1.6]} />
      <directionalLight position={[7, 12, 4]} intensity={2.4} castShadow shadow-mapSize={[1024, 1024]} />
      {level.map((spec, index) => (
        <BalloonActor
          key={`balloon-${spec.id}`}
          spec={spec}
          elapsedRef={elapsedRef}
          statusRef={statusRef}
          meshRef={(mesh) => { meshRefs.current[index] = mesh; }}
          camera={camera}
          poseRef={props.poseRef}
          viewport={props.viewport}
          onHit={props.onHit}
          onDodge={props.onDodge}
          onWhistle={(duration) => arcadeAudio.playIncomingWhistle(duration)}
          reducedMotion={props.reducedMotion}
        />
      ))}
      {!props.sandboxMode && deliveries.map((upgrade) => {
        const prior = level[upgrade.afterBalloon - 1];
        return (
          <UpgradeDeliveryDrone
            key={upgrade.key}
            deliveryKey={upgrade.key}
            id={upgrade.id}
            showAt={prior.spawnAt + prior.duration + 0.35}
            elapsedRef={elapsedRef}
            claimedRef={claimedUpgradesRef}
            groupRef={(group) => { upgradeRefs.current[upgrade.key] = group; }}
            camera={camera}
            poseRef={props.poseRef}
            viewport={props.viewport}
            reducedMotion={props.reducedMotion}
            onArrive={props.onUpgradeAvailable}
            onExpire={props.onUpgradeExpired}
          />
        );
      })}
    </>
  );
}

function BalloonActor({
  spec,
  elapsedRef,
  statusRef,
  meshRef,
  camera,
  poseRef,
  viewport,
  onHit,
  onDodge,
  onWhistle,
  reducedMotion,
}: {
  spec: BalloonSpec;
  elapsedRef: React.MutableRefObject<number>;
  statusRef: React.MutableRefObject<BalloonStatus[]>;
  meshRef: (mesh: THREE.Sprite | null) => void;
  camera: THREE.Camera;
  poseRef: React.MutableRefObject<Pose>;
  viewport: CalibrationProfile["viewport"];
  onHit: () => void;
  onDodge: () => void;
  onWhistle: (duration: number) => (() => void) | null;
  reducedMotion: boolean;
}) {
  const ref = useRef<THREE.Sprite | null>(null);
  const invulnerableRef = useRef(0);
  const whistleStopRef = useRef<(() => void) | null>(null);
  const art = BALLOON_ART_BY_COLOR[spec.color] ?? BALLOON_ART_BY_COLOR["#ff4f64"];
  const texture = useLoader(THREE.TextureLoader, art.src);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;

  useEffect(() => () => whistleStopRef.current?.(), []);

  useFrame(() => {
    const mesh = ref.current;
    if (!mesh) return;
    if (statusRef.current[spec.id] !== "pending") {
      whistleStopRef.current?.();
      whistleStopRef.current = null;
      return;
    }
    const elapsed = elapsedRef.current;
    if (elapsed < spec.spawnAt) {
      whistleStopRef.current?.();
      whistleStopRef.current = null;
      mesh.visible = false;
      return;
    }
    const end = spec.spawnAt + spec.duration;
    if (elapsed >= end) {
      whistleStopRef.current?.();
      whistleStopRef.current = null;
      mesh.visible = false;
      const impact = playablePortalPosition(portalScreenPosition({ x: spec.targetX, y: spec.targetY, z: 6.5 }, poseRef.current, viewport));
      statusRef.current[spec.id] = Math.hypot(impact.x, impact.y) < 0.34 ? "hit" : "dodged";
      if (statusRef.current[spec.id] === "hit" && elapsed > invulnerableRef.current) {
        invulnerableRef.current = elapsed + 0.9;
        onHit();
      } else onDodge();
      return;
    }
    if (!whistleStopRef.current) {
      // Audio is optional feedback and must never be allowed to abort R3F's
      // frame callback. Some browsers reject oscillator scheduling while the
      // audio context is resuming; balloon physics must continue regardless.
      try {
        whistleStopRef.current = onWhistle(end - elapsed);
      } catch {
        whistleStopRef.current = null;
      }
    }
    const progress = THREE.MathUtils.clamp((elapsed - spec.spawnAt) / spec.duration, 0, 1);
    if (progress < balloonEmergenceAt(spec)) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    const position = playablePortalPosition(portalScreenPosition(balloonPosition(spec, elapsed), poseRef.current, viewport));
    const size = balloonScaleAt(spec, elapsed);
    const perspective = camera as THREE.PerspectiveCamera;
    const distance = Math.max(0.25, perspective.position.z - position.z);
    const halfHeight = Math.tan(THREE.MathUtils.degToRad(perspective.fov * .5)) * distance;
    const halfWidth = halfHeight * perspective.aspect;
    mesh.position.set(perspective.position.x + position.x * halfWidth, perspective.position.y + position.y * halfHeight, position.z);
    if (!reducedMotion) {
      const flutter = Math.sin(elapsed * 5.2 + spec.id * 1.7);
      const wobble = Math.sin(elapsed * 8.1 + spec.id * 0.73);
      mesh.rotation.x = 0;
      mesh.rotation.y = 0;
      mesh.rotation.z = flutter * 0.085;
      mesh.scale.set(
        spec.scale * size * art.aspect * 2 * (1 + wobble * 0.045),
        spec.scale * size * 2 * (1 - wobble * 0.035),
        spec.scale * size,
      );
    } else mesh.scale.set(spec.scale * size * art.aspect * 2, spec.scale * size * 2, spec.scale * size);
  });

  return (
    <sprite ref={(sprite) => { ref.current = sprite; meshRef(sprite); }} visible={false} frustumCulled={false} renderOrder={5}>
      <spriteMaterial map={texture} color="#ffffff" transparent alphaTest={0.025} depthTest={false} depthWrite={false} toneMapped={false} />
    </sprite>
  );
}

function UpgradeDeliveryDrone({
  deliveryKey,
  id,
  showAt,
  elapsedRef,
  claimedRef,
  groupRef,
  camera,
  poseRef,
  viewport,
  reducedMotion,
  onArrive,
  onExpire,
}: {
  deliveryKey: string;
  id: UpgradeId;
  showAt: number;
  elapsedRef: React.MutableRefObject<number>;
  claimedRef: React.MutableRefObject<Set<string>>;
  groupRef: (group: THREE.Group | null) => void;
  camera: THREE.Camera;
  poseRef: React.MutableRefObject<Pose>;
  viewport: CalibrationProfile["viewport"];
  reducedMotion: boolean;
  onArrive: (id: UpgradeId) => void;
  onExpire: (id: UpgradeId) => void;
}) {
  const ref = useRef<THREE.Group | null>(null);
  const announcedRef = useRef(false);
  const expiredRef = useRef(false);
  const [droneTexture, iconTexture] = useLoader(THREE.TextureLoader, [
    publicUrl("assets/backyard-lab/upgrade-delivery-drone-v1.png"),
    UPGRADE_ART[id],
  ]);
  droneTexture.colorSpace = THREE.SRGBColorSpace;
  iconTexture.colorSpace = THREE.SRGBColorSpace;

  useFrame(() => {
    const group = ref.current;
    if (!group) return;
    if (claimedRef.current.has(deliveryKey)) {
      group.visible = false;
      return;
    }
    const elapsed = elapsedRef.current;
    const endAt = showAt + UPGRADE_DELIVERY_WINDOW_SECONDS;
    group.visible = elapsed >= showAt && elapsed <= endAt;
    if (group.visible) {
      if (!announcedRef.current) {
        announcedRef.current = true;
        onArrive(id);
      }
      const source = upgradeDronePosition(id, elapsed, showAt);
      const position = playablePortalPosition(portalScreenPosition(source, poseRef.current, viewport));
      const perspective = camera as THREE.PerspectiveCamera;
      const distance = Math.max(0.25, perspective.position.z - position.z);
      const halfHeight = Math.tan(THREE.MathUtils.degToRad(perspective.fov * 0.5)) * distance;
      const halfWidth = halfHeight * perspective.aspect;
      group.position.set(
        perspective.position.x + position.x * halfWidth,
        perspective.position.y + position.y * halfHeight,
        position.z,
      );
      if (!reducedMotion) {
        group.rotation.z = Math.sin(elapsed * 1.7 + id.length) * 0.035;
        const hover = 1 + Math.sin(elapsed * 3.1) * 0.018;
        group.scale.setScalar(hover);
      }
    }
    if (elapsed > endAt && !expiredRef.current) {
      expiredRef.current = true;
      claimedRef.current.add(deliveryKey);
      group.visible = false;
      onExpire(id);
    }
  });

  return (
    <group ref={(group) => { ref.current = group; groupRef(group); }} visible={false}>
      <pointLight color="#66edff" intensity={2.4} distance={4.5} />
      <sprite scale={[3.8, 2.53, 1]} renderOrder={6}>
        <spriteMaterial map={droneTexture} transparent alphaTest={0.02} depthTest={false} depthWrite={false} toneMapped={false} />
      </sprite>
      <sprite position={[0, -0.03, 0.04]} scale={[0.72, 0.72, 1]} renderOrder={7}>
        <spriteMaterial map={iconTexture} transparent alphaTest={0.02} depthTest={false} depthWrite={false} toneMapped={false} />
      </sprite>
    </group>
  );
}
