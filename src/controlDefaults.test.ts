import { describe, expect, it } from "vitest";
import {
  DEFAULT_CONTROL_SETTINGS,
  createCalibrationProfile,
  createWebcamMappedProfile,
  migrateCalibrationProfile,
  resetControlSettings,
} from "./controlDefaults";

const range = { left: 0.1, right: 0.12, up: 0.08, down: 0.09 };
const neutral = { x: 0.5, y: 0.48 };

describe("control profile defaults", () => {
  it("creates the approved live-tuned default profile", () => {
    const profile = createCalibrationProfile({ neutral, range, trigger: "mouth" });
    expect(profile.schemaVersion).toBe(6);
    expect(profile.flip).toEqual({ x: false, y: true });
    expect(profile.sensitivity).toEqual({ x: 0.9, y: 2.2 });
    expect(profile.thresholds.mouthFire).toBe(0.19);
    expect(profile.thresholds.blinkFire).toBe(0.2);
    expect(profile.viewport.zoom).toBe(2.15);
    expect(profile.viewport.pan.x).toBeLessThan(0.5);
    expect(profile.smoothing).toBe(0.24);
    expect(profile.laser).toEqual(DEFAULT_CONTROL_SETTINGS.laser);
    expect(profile.balloon).toEqual(DEFAULT_CONTROL_SETTINGS.balloon);
  });

  it("maps the webcam frame directly to normalized view bounds", () => {
    const profile = createWebcamMappedProfile("blink");
    expect(profile.neutral).toMatchObject({ x: 0.5, y: 0.5 });
    expect(profile.range).toEqual({ left: 0.5, right: 0.5, up: 0.5, down: 0.5 });
    expect(profile.trigger).toBe("blink");
  });

  it("migrates a version-one calibration without losing its range", () => {
    const migrated = migrateCalibrationProfile({
      schemaVersion: 1,
      neutral,
      range,
      sensitivity: 1.2,
      smoothing: 0.4,
      trigger: "blink",
      calibratedAt: 12,
    });
    expect(migrated?.range).toEqual(range);
    expect(migrated?.trigger).toBe("blink");
    expect(migrated?.sensitivity.x).toBeCloseTo(1.2);
    expect(migrated?.flip.x).toBe(DEFAULT_CONTROL_SETTINGS.flip.x);
  });

  it("migrates version-two aiming profiles to the calmer fixed-aim viewport", () => {
    const migrated = migrateCalibrationProfile({
      schemaVersion: 2,
      neutral,
      range,
      sensitivity: { x: 1.2, y: 0.9 },
      smoothing: 0.2,
      aimCenter: { x: 0, y: 0.68 },
      trigger: "mouth",
    });
    expect(migrated?.schemaVersion).toBe(6);
    expect(migrated?.viewport).toEqual(DEFAULT_CONTROL_SETTINGS.viewport);
    expect(migrated?.sensitivity).toEqual(DEFAULT_CONTROL_SETTINGS.sensitivity);
    expect(migrated?.smoothing).toBe(DEFAULT_CONTROL_SETTINGS.smoothing);
  });

  it("adds laser calibration defaults to version-four profiles", () => {
    const migrated = migrateCalibrationProfile({
      schemaVersion: 4,
      neutral,
      range,
      trigger: "mouth",
    });
    expect(migrated?.schemaVersion).toBe(6);
    expect(migrated?.laser).toEqual(DEFAULT_CONTROL_SETTINGS.laser);
  });

  it("resets controls while preserving captured head range", () => {
    const profile = createCalibrationProfile({ neutral, range, trigger: "mouth" });
    const reset = resetControlSettings({ ...profile, sensitivity: { x: 2, y: 2 } });
    expect(reset.range).toEqual(range);
    expect(reset.sensitivity).toEqual(DEFAULT_CONTROL_SETTINGS.sensitivity);
  });
});
