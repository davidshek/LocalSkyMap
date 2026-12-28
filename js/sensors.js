/**
 * js/sensors.js — Geolocation & iPhone DeviceOrientation (Compass + Gyroscope) controller.
 *
 * Uses W3C Z-X'-Y'' rotation matrices + iOS webkitCompassHeading to compute
 * gimbal-lock-free look vector (azimuth, altitude, screenRoll) when pointing
 * the back of the iPhone toward the sky.
 */

import { clamp, DEG2RAD, normDeg, RAD2DEG } from "./astro.js";

/**
 * Safe elevation & accuracy bounds for iOS webkitCompassHeading yaw calibration.
 * Above ~35–45° elevation on iOS, CoreLocation CLHeading / webkitCompassHeading
 * flips 180° as the screen tilts face-down; holding yawOffsetDeg outside this
 * band keeps the 3D gyroscope rotation matrix completely flip-free up to zenith.
 */
export const COMPASS_SAFE_ALT_MIN_DEG = -30;
export const COMPASS_SAFE_ALT_MAX_DEG = 30;
export const COMPASS_MAX_ACCURACY_DEG = 50;
export const COMPASS_MAX_JUMP_DEG = 60;
export const COMPASS_MIN_UP_Z = 0.3;

/** Request current GPS coordinates with friendly Cantonese error handling */
export function requestGPSLocation() {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new Error("此瀏覽器不支援 GPS 定位功能。"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          altitude: typeof pos.coords.altitude === "number" && !Number.isNaN(pos.coords.altitude)
            ? pos.coords.altitude
            : null,
        });
      },
      (err) => {
        if (err.code === 1) {
          reject(new Error("定位權限被拒絕，請喺 iPhone 設定允許 Safari 存取位置，或手動揀選地點。"));
        } else if (err.code === 2) {
          reject(new Error("暫時無法取得 GPS 訊號，請確認身處開闊位置或手動揀選地點。"));
        } else {
          reject(new Error("定位逾時，請再試一次或手動揀選地點。"));
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  });
}

function getScreenOrientationRad() {
  if (typeof window === "undefined") return 0;
  if (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === "number") {
    return window.screen.orientation.angle * DEG2RAD;
  }
  if (typeof window.orientation === "number") {
    return window.orientation * DEG2RAD;
  }
  return 0;
}

/**
 * Compute world ENU (East=X, North=Y, Up=Z) rotation matrix from W3C Euler angles (alpha, beta, gamma)
 * and screen orientation angle.
 */
export function deviceToWorldVectors(alphaDeg, betaDeg, gammaDeg, screenAngleRad = 0) {
  const a = alphaDeg * DEG2RAD;
  const b = betaDeg * DEG2RAD;
  const g = gammaDeg * DEG2RAD;

  const cA = Math.cos(a), sA = Math.sin(a);
  const cB = Math.cos(b), sB = Math.sin(b);
  const cG = Math.cos(g), sG = Math.sin(g);

  // R = Rz(alpha) * Rx(beta) * Ry(gamma)
  const r11 = cA * cG - sA * sB * sG;
  const r12 = -cB * sA;
  const r13 = cA * sG + sA * sB * cG;

  const r21 = cG * sA + cA * sB * sG;
  const r22 = cA * cB;
  const r23 = sA * sG - cA * sB * cG;

  const r31 = -cB * sG;
  const r32 = sB;
  const r33 = cB * cG;

  // Back camera points along device -Z: (0, 0, -1)
  const lookE = -r13;
  const lookN = -r23;
  const lookU = -r33;

  // Screen up vector compensated for portrait/landscape rotation
  // In portrait (0°), screen up is device +Y (0, 1, 0).
  // Rotating screen clockwise by angle theta rotates screen up to (-sin(theta), cos(theta), 0).
  const ux = -Math.sin(screenAngleRad);
  const uy = Math.cos(screenAngleRad);

  const upE = r11 * ux + r12 * uy;
  const upN = r21 * ux + r22 * uy;
  const upU = r31 * ux + r32 * uy;

  return {
    look: [lookE, lookN, lookU],
    up: [upE, upN, upU],
  };
}

/** Shortest signed circular angular difference toDeg - fromDeg in [-180, 180) */
export function shortestAngleDiffDeg(fromDeg, toDeg) {
  return ((normDeg(toDeg) - normDeg(fromDeg) + 540) % 360) - 180;
}

/** Smooth circular angle lerp (degrees) */
function lerpAngleDeg(current, target, factor) {
  return normDeg(current + shortestAngleDiffDeg(current, target) * factor);
}

/**
 * Manages live compass/gyroscope orientation updates for iPhone Safari & Android browsers.
 */
export class OrientationController {
  constructor(onUpdate) {
    this.onUpdate = onUpdate;
    this.active = false;
    this.hasReading = false;
    this.yawOffsetDeg = null;
    this.compassCalibrated = false;
    this.smoothAz = 180;
    this.smoothAlt = 35;
    this.smoothRoll = 0;
    this.compassAccuracy = null;
    this._boundHandler = this._handleEvent.bind(this);
  }

  /**
   * Must be invoked directly inside a user click/touch event handler on iOS 13+.
   */
  async start() {
    if (this.active) return { ok: true, status: "active" };

    if (typeof window.DeviceOrientationEvent === "undefined") {
      return { ok: false, status: "unsupported", message: "此裝置不支援陀螺儀感應器，已切換為手動拖曳環視模式。" };
    }

    if (typeof window.DeviceOrientationEvent.requestPermission === "function") {
      try {
        const res = await window.DeviceOrientationEvent.requestPermission();
        if (res !== "granted") {
          return {
            ok: false,
            status: "denied",
            message: "未獲授權存取方向與動作感應器，仍可使用手指拖曳瀏覽天空。",
          };
        }
      } catch (err) {
        return {
          ok: false,
          status: "error",
          message: "無法請求感應器權限（iPhone 必須於 HTTPS 網頁下開啟），仍可手動拖曳天空。",
        };
      }
    }

    this.active = true;
    this.hasReading = false;
    this.yawOffsetDeg = null;
    this.compassCalibrated = false;

    // Prefer deviceorientationabsolute on Android if supported, else standard deviceorientation (iOS)
    if ("ondeviceorientationabsolute" in window) {
      window.addEventListener("deviceorientationabsolute", this._boundHandler, true);
    }
    window.addEventListener("deviceorientation", this._boundHandler, true);
    return { ok: true, status: "active" };
  }

  /**
   * Clear locked compass yaw offset so the next valid low-elevation reading
   * re-acquires magnetic north cleanly (useful after magnetic interference).
   */
  recalibrateHeading() {
    this.yawOffsetDeg = null;
    this.compassCalibrated = false;
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    window.removeEventListener("deviceorientationabsolute", this._boundHandler, true);
    window.removeEventListener("deviceorientation", this._boundHandler, true);
  }

  _handleEvent(event) {
    if (!this.active) return;
    if (event.alpha == null || event.beta == null || event.gamma == null) return;

    const screenAngle = getScreenOrientationRad();
    const { look, up } = deviceToWorldVectors(event.alpha, event.beta, event.gamma, screenAngle);

    // Raw azimuth from alpha frame (clockwise from +Y/North)
    let rawAz = normDeg(Math.atan2(look[0], look[1]) * RAD2DEG);
    const alt = Math.asin(clamp(look[2], -1, 1)) * RAD2DEG;

    // Calibrate yaw offset using iOS webkitCompassHeading ONLY within the safe low-elevation zone.
    const inSafeCompassZone =
      alt >= COMPASS_SAFE_ALT_MIN_DEG &&
      alt <= COMPASS_SAFE_ALT_MAX_DEG &&
      up[2] > COMPASS_MIN_UP_Z;

    let justCalibrated = false;
    if (typeof event.webkitCompassHeading === "number" && !Number.isNaN(event.webkitCompassHeading)) {
      const hasAccuracy =
        typeof event.webkitCompassAccuracy === "number" && !Number.isNaN(event.webkitCompassAccuracy);
      if (hasAccuracy) {
        this.compassAccuracy = event.webkitCompassAccuracy;
      }

      const accuracyValid = !hasAccuracy || event.webkitCompassAccuracy >= 0;
      const accuracyGoodForRefine =
        !hasAccuracy ||
        (event.webkitCompassAccuracy >= 0 && event.webkitCompassAccuracy <= COMPASS_MAX_ACCURACY_DEG);

      if (inSafeCompassZone && accuracyValid) {
        const screenDeg = screenAngle * RAD2DEG;
        const trueHeading = normDeg(event.webkitCompassHeading + screenDeg);
        const desiredOffset = normDeg(trueHeading - rawAz);

        if (this.yawOffsetDeg === null) {
          this.yawOffsetDeg = desiredOffset;
          this.compassCalibrated = true;
          justCalibrated = true;
        } else if (accuracyGoodForRefine) {
          const offsetJump = Math.abs(shortestAngleDiffDeg(this.yawOffsetDeg, desiredOffset));
          if (offsetJump <= COMPASS_MAX_JUMP_DEG) {
            this.yawOffsetDeg = lerpAngleDeg(this.yawOffsetDeg, desiredOffset, 0.05);
          }
        }
      }
    } else if (event.absolute) {
      this.yawOffsetDeg = 0;
      this.compassCalibrated = true;
    } else {
      // Relative-only device without magnetic compass: avoid nagging for compass calibration
      this.compassCalibrated = true;
    }

    const finalAz = normDeg(rawAz + (this.yawOffsetDeg || 0));

    // Compute screen roll relative to local horizon
    // Local horizon-right vector perpendicular to look in ENU: cross(look, [0, 0, 1]) normalized
    const rightE = look[1];
    const rightN = -look[0];
    const rightNorm = Math.hypot(rightE, rightN);
    let rollRad = 0;
    if (rightNorm > 0.08) {
      const rE = rightE / rightNorm;
      const rN = rightN / rightNorm;
      // Local sky-up vector perpendicular to look: cross(right, look)
      const skyUpE = rN * look[2];
      const skyUpN = -rE * look[2];
      const skyUpU = rE * look[1] - rN * look[0];
      const dotUp = up[0] * skyUpE + up[1] * skyUpN + up[2] * skyUpU;
      const dotRight = up[0] * rE + up[1] * rN;
      rollRad = Math.atan2(dotRight, dotUp);
    }

    if (!this.hasReading) {
      this.smoothAz = finalAz;
      this.smoothAlt = alt;
      this.smoothRoll = rollRad;
      this.hasReading = true;
    } else {
      const alpha = 0.22;
      this.smoothAz = justCalibrated ? finalAz : lerpAngleDeg(this.smoothAz, finalAz, alpha);
      this.smoothAlt = this.smoothAlt + (alt - this.smoothAlt) * alpha;
      // Smooth roll across -PI..PI wrap
      let dRoll = rollRad - this.smoothRoll;
      while (dRoll > Math.PI) dRoll -= Math.PI * 2;
      while (dRoll < -Math.PI) dRoll += Math.PI * 2;
      this.smoothRoll += dRoll * alpha;
    }

    if (this.onUpdate) {
      this.onUpdate({
        az: this.smoothAz,
        alt: clamp(this.smoothAlt, -85, 89.5),
        rollRad: this.smoothRoll,
        accuracy: this.compassAccuracy,
        compassCalibrated: this.compassCalibrated,
        usingGyroHold: this.compassCalibrated && !inSafeCompassZone,
      });
    }
  }
}
