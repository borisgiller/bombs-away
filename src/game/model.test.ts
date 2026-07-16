import { describe, expect, it } from "vitest";
import { DEFAULT_CONTROL_SETTINGS } from "../controlDefaults";
import { activeLaserDurationMs, balloonEmergenceAt, balloonLaserHitRadius, balloonPosition, balloonScaleAt, campaignLevelDefinition, CAMPAIGN_TOTAL_BALLOONS, createCampaignLevel, createLevelOne, FENCE_DEPTH_Z, IMPACT_DEPTH_Z, laserRayOffsets, photoLineScreenPercent, physicalEmergenceProgress, playablePortalPosition, portalScreenPosition, scoreForPop, seededRandom, UPGRADE_DELIVERY_WINDOW_SECONDS, upgradeDronePosition, upgradeScheduleForLevel } from "./model";

describe("level model", () => {
  it("builds a deterministic five-balloon opening level", () => {
    expect(createLevelOne(9)).toEqual(createLevelOne(9));
    expect(createLevelOne(9)).toHaveLength(5);
    expect(createLevelOne(9)).not.toEqual(createLevelOne(10));
  });

  it("escalates through ten levels from 5 to 50 balloons", () => {
    const definitions = Array.from({ length: 10 }, (_, index) => campaignLevelDefinition(index + 1));
    expect(definitions.map((level) => level.balloonCount)).toEqual([5, 10, 15, 20, 25, 30, 35, 40, 45, 50]);
    expect(definitions.reduce((total, level) => total + level.balloonCount, 0)).toBe(CAMPAIGN_TOTAL_BALLOONS);
    expect(definitions[9].intervalSeconds).toBeLessThan(definitions[0].intervalSeconds);
    expect(definitions[9].flightSeconds).toBeLessThan(definitions[0].flightSeconds);
    expect(definitions[9].targetScatter).toBeGreaterThan(definitions[0].targetScatter);
  });

  it("keeps all ten level schedules continuous with an immediate first throw", () => {
    for (let levelNumber = 1; levelNumber <= 10; levelNumber += 1) {
      const level = createCampaignLevel(levelNumber);
      expect(level[0].spawnAt).toBeCloseTo(0.25, 8);
      expect(level).toHaveLength(levelNumber * 5);
      for (let index = 1; index < level.length; index += 1) {
        const gap = level[index].spawnAt - level[index - 1].spawnAt;
        expect(Number.isFinite(gap)).toBe(true);
        expect(gap).toBeGreaterThan(0);
        expect(gap).toBeLessThan(level[index - 1].duration);
      }
      expect(level.every((balloon) => Number.isFinite(balloon.duration) && balloon.duration > 0)).toBe(true);
    }
  });

  it("adds more upgrade deliveries as the campaign advances", () => {
    expect(upgradeScheduleForLevel(1)).toHaveLength(1);
    expect(upgradeScheduleForLevel(4)).toHaveLength(2);
    expect(upgradeScheduleForLevel(7)).toHaveLength(3);
    for (let level = 1; level <= 10; level += 1) {
      const count = campaignLevelDefinition(level).balloonCount;
      expect(upgradeScheduleForLevel(level).every((delivery) => delivery.afterBalloon >= 1 && delivery.afterBalloon < count)).toBe(true);
    }
  });

  it("places a balloon at the launch and impact positions", () => {
    const balloon = createLevelOne()[0];
    const launch = balloonPosition(balloon, balloon.spawnAt);
    const emergence = balloonPosition(balloon, balloon.spawnAt + balloon.duration * balloonEmergenceAt(balloon));
    expect(launch.y).toBe(DEFAULT_CONTROL_SETTINGS.balloon.fenceBottom);
    expect(launch.z).toBeLessThan(FENCE_DEPTH_Z);
    expect(emergence.y).toBeGreaterThan(DEFAULT_CONTROL_SETTINGS.balloon.fenceTop);
    expect(emergence.z).toBeCloseTo(FENCE_DEPTH_Z);
    expect(balloonScaleAt(balloon, balloon.spawnAt)).toBe(DEFAULT_CONTROL_SETTINGS.balloon.initialScale);
    expect(balloonScaleAt(balloon, balloon.spawnAt + balloon.duration)).toBe(DEFAULT_CONTROL_SETTINGS.balloon.finalScale);
    expect(balloonPosition(balloon, balloon.spawnAt + balloon.duration).z).toBeCloseTo(IMPACT_DEPTH_Z);
  });

  it("uses one constant-gravity visible trajectory without a mid-flight steering join", () => {
    const balloon = createLevelOne()[0];
    const emergeAt = balloonEmergenceAt(balloon);
    const samples = [0, 0.25, 0.5, 0.75, 1].map((visibleProgress) =>
      {
        const progress = emergeAt + (1 - emergeAt) * visibleProgress;
        return balloonPosition(balloon, balloon.spawnAt + balloon.duration * progress);
      },
    );
    const ySecondDifferences = [1, 2, 3].map((index) =>
      samples[index + 1].y - 2 * samples[index].y + samples[index - 1].y,
    );
    expect(ySecondDifferences[1]).toBeCloseTo(ySecondDifferences[0], 8);
    expect(ySecondDifferences[2]).toBeCloseTo(ySecondDifferences[0], 8);
    expect(samples[4].x).toBeCloseTo(balloon.targetX, 8);
    expect(samples[4].y).toBeCloseTo(balloon.targetY, 8);
    expect(samples[4].z).toBeCloseTo(IMPACT_DEPTH_Z, 8);
    const xSteps = [0, 1, 2, 3].map((index) => samples[index + 1].x - samples[index].x);
    expect(xSteps.every((step) => Math.abs(step - xSteps[0]) < 1e-8)).toBe(true);
  });

  it("scatters throws across both horizontal directions with constant lateral velocity", () => {
    const level = createCampaignLevel(3);
    expect(level.some((balloon) => balloon.targetX > balloon.startX)).toBe(true);
    expect(level.some((balloon) => balloon.targetX < balloon.startX)).toBe(true);
    expect(new Set(level.map((balloon) => balloon.targetX.toFixed(4))).size).toBe(level.length);
  });

  it("caps combo scoring at x5", () => {
    expect(scoreForPop(1)).toBe(100);
    expect(scoreForPop(4)).toBe(400);
    expect(scoreForPop(12)).toBe(500);
  });

  it("stacks prism and cooling upgrade tiers on the real laser window", () => {
    expect(activeLaserDurationMs(DEFAULT_CONTROL_SETTINGS.laser)).toBe(680);
    expect(activeLaserDurationMs(DEFAULT_CONTROL_SETTINGS.laser, 1)).toBe(1360);
    expect(activeLaserDurationMs(DEFAULT_CONTROL_SETTINGS.laser, 2, 2)).toBeGreaterThan(1600);
    expect(laserRayOffsets(0)).toEqual([0]);
    expect(laserRayOffsets(1)).toHaveLength(3);
    expect(laserRayOffsets(2)).toHaveLength(5);
    expect(laserRayOffsets(5)).toHaveLength(7);
  });

  it("accepts contact with the complete rendered balloon silhouette", () => {
    expect(balloonLaserHitRadius(0.5, 0)).toBeGreaterThan(0.5);
    expect(balloonLaserHitRadius(0.5, 2)).toBeGreaterThan(balloonLaserHitRadius(0.5, 1));
  });

  it("uses broad readable balloon arcs", () => {
    const level = createCampaignLevel(10);
    expect(Math.min(...level.map((balloon) => balloon.arc))).toBeGreaterThanOrEqual(0.15);
    expect(Math.max(...level.map((balloon) => balloon.arc))).toBeGreaterThan(0.25);
  });

  it("uses the photographed 100-foot yard and a thrower 16 feet behind the fence", () => {
    const progress = physicalEmergenceProgress(DEFAULT_CONTROL_SETTINGS.balloon);
    expect(progress).toBeCloseTo(16 / 116, 8);
    const balloon = createLevelOne()[0];
    expect(balloonEmergenceAt(balloon)).toBeCloseTo(progress, 8);
    expect(balloonPosition(balloon, balloon.spawnAt + balloon.duration * progress).z).toBeCloseTo(FENCE_DEPTH_Z, 8);
  });

  it("launches every balloon from the fence center into the reachable head range", () => {
    const level = createCampaignLevel(10);
    const viewport = DEFAULT_CONTROL_SETTINGS.viewport;
    const impactParallax = 1 + viewport.depthEffect;
    const requiredX = level.map((balloon) => (balloon.targetX - viewport.framing.x) * viewport.zoom / (viewport.pan.x * 2 * impactParallax));
    const requiredY = level.map((balloon) => (balloon.targetY - viewport.framing.y) * viewport.zoom / (viewport.pan.y * 2 * impactParallax));
    expect(level.every((balloon) => Math.abs(balloon.startX) <= DEFAULT_CONTROL_SETTINGS.balloon.originScatter)).toBe(true);
    expect(level.every((balloon) => balloon.startY === DEFAULT_CONTROL_SETTINGS.balloon.fenceBottom)).toBe(true);
    expect(Math.max(...requiredX.map(Math.abs))).toBeLessThanOrEqual(DEFAULT_CONTROL_SETTINGS.balloon.destinationScatter.x);
    expect(Math.max(...requiredY.map(Math.abs))).toBeLessThanOrEqual(0.9 * DEFAULT_CONTROL_SETTINGS.balloon.destinationScatter.y);
    expect(Math.max(...requiredX) - Math.min(...requiredX)).toBeGreaterThan(1.75 * DEFAULT_CONTROL_SETTINGS.balloon.destinationScatter.x);
    expect(Math.max(...requiredY) - Math.min(...requiredY)).toBeGreaterThan(1.65 * DEFAULT_CONTROL_SETTINGS.balloon.destinationScatter.y);
    expect(new Set(level.map((balloon) => `${balloon.targetX.toFixed(2)},${balloon.targetY.toFixed(2)}`)).size).toBe(50);
  });

  it("returns repeatable pseudo-random values", () => {
    const a = seededRandom(12);
    const b = seededRandom(12);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it("keeps upgrade drones in the balloon lane for a ten-second intercept pass", () => {
    expect(UPGRADE_DELIVERY_WINDOW_SECONDS).toBe(10);
    const samples = [0, 2.5, 5, 7.5, 10].map((elapsed) => upgradeDronePosition("lens", elapsed, 0));
    expect(samples.every((position) => Math.abs(position.x) < 0.72)).toBe(true);
    expect(samples.every((position) => position.y > -0.18 && position.y < 0.36)).toBe(true);
    expect(samples[0].x).toBeLessThan(samples[4].x);
  });

  it("locks fence launches to the image plane and adds near-field parallax", () => {
    const view = { x: 0.25, y: -0.2 };
    const viewport = DEFAULT_CONTROL_SETTINGS.viewport;
    const fenceOrigin = { x: 0, y: DEFAULT_CONTROL_SETTINGS.balloon.fenceTop };
    const atFence = portalScreenPosition({ ...fenceOrigin, z: -18 }, view, viewport);
    const nearPlayer = portalScreenPosition({ ...fenceOrigin, z: 6.5 }, view, viewport);
    expect(atFence.x).toBeCloseTo(
      (fenceOrigin.x - viewport.framing.x) * viewport.zoom - view.x * viewport.pan.x * 2,
    );
    expect(atFence.y).toBeCloseTo(
      (fenceOrigin.y - viewport.framing.y) * viewport.zoom - view.y * viewport.pan.y * 2,
    );
    expect(Math.abs(nearPlayer.x)).toBeGreaterThan(Math.abs(atFence.x));
    expect(nearPlayer.y).toBeGreaterThan(atFence.y);
  });

  it("does not flatten a ballistic path against artificial portal limits", () => {
    expect(playablePortalPosition({ x: -2.4, y: 3.1, z: -4 })).toEqual({ x: -2.4, y: 3.1, z: -4 });
    expect(playablePortalPosition({ x: 0.3, y: -2.2, z: 1 })).toEqual({ x: 0.3, y: -2.2, z: 1 });
  });

  it("projects sandbox photo guides with the exact zoomed plate transform", () => {
    const viewport = DEFAULT_CONTROL_SETTINGS.viewport;
    const neutral = photoLineScreenPercent(-0.15, 0, viewport);
    const moved = photoLineScreenPercent(-0.15, 0.4, viewport);
    expect(moved - neutral).toBeCloseTo(0.4 * viewport.pan.y * 100, 8);
    const zoomed = photoLineScreenPercent(-0.15, 0, { ...viewport, zoom: viewport.zoom * 1.5 });
    expect(zoomed - 50).toBeCloseTo((neutral - 50) * 1.5, 8);
  });
});
