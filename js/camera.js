/**
 * js/camera.js — iPhone Safari & PWA Rear Camera (getUserMedia) AR Controller.
 *
 * Handles:
 *  - Rear camera selection (facingMode: "environment") with graceful fallbacks
 *  - Mandatory iOS inline playback attributes (playsInline, muted)
 *  - iOS PWA visibilitychange lifecycle recovery (stops tracks in background, restarts on return)
 */

export class ARCameraController {
  constructor(videoEl, onStateChange = null) {
    this.videoEl = videoEl;
    this.onStateChange = onStateChange;
    this.stream = null;
    this.active = false;
    this.shouldResumeOnVisible = false;

    this._onVisibilityChange = this._handleVisibilityChange.bind(this);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this._onVisibilityChange);
    }
  }

  /**
   * Request rear camera access. Must be triggered inside a direct user click/touch gesture on iOS.
   * Returns { ok: boolean, message?: string }.
   */
  async start() {
    if (this.active && this.stream) {
      return { ok: true };
    }

    if (typeof navigator === "undefined" || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return {
        ok: false,
        message: "此瀏覽器不支援相機存取（iPhone 必須喺 HTTPS 網址下開啟）。",
      };
    }

    const attempts = [
      {
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      },
      {
        audio: false,
        video: { facingMode: "environment" },
      },
      {
        audio: false,
        video: true,
      },
    ];

    let stream = null;
    let lastErr = null;
    for (const constraints of attempts) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        break;
      } catch (err) {
        lastErr = err;
        // Stop retrying if user explicitly denied permission
        if (err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError")) {
          break;
        }
      }
    }

    if (!stream) {
      let msg = "無法開啟相機，請確認已允許 Safari 存取相機權限。";
      if (lastErr && (lastErr.name === "NotAllowedError" || lastErr.name === "PermissionDeniedError")) {
        msg = "相機權限被拒絕，請喺 iPhone 設定允許此網站使用相機。";
      } else if (lastErr && lastErr.name === "NotFoundError") {
        msg = "此裝置搵唔到可用嘅相機鏡頭。";
      }
      this._emitState(false);
      return { ok: false, message: msg };
    }

    this.stream = stream;
    this.active = true;
    this.shouldResumeOnVisible = true;

    const v = this.videoEl;
    v.muted = true;
    v.playsInline = true;
    v.setAttribute("playsinline", "");
    v.setAttribute("webkit-playsinline", "");
    v.setAttribute("muted", "");
    v.srcObject = stream;
    v.classList.remove("hidden");

    try {
      await v.play();
    } catch {
      // Some browsers resolve play() automatically via autoplay attribute
    }

    this._emitState(true);
    return { ok: true };
  }

  /** Stop all camera tracks immediately and hide video layer */
  stop({ keepResumeFlag = false } = {}) {
    if (!keepResumeFlag) {
      this.shouldResumeOnVisible = false;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.pause();
      this.videoEl.srcObject = null;
      this.videoEl.classList.add("hidden");
    }
    const wasActive = this.active;
    this.active = false;
    if (wasActive && !keepResumeFlag) {
      this._emitState(false);
    }
  }

  _handleVisibilityChange() {
    if (document.visibilityState === "hidden") {
      if (this.active) {
        // Release camera cleanly in background (prevents frozen frame on iOS PWA resume)
        this.stop({ keepResumeFlag: true });
      }
    } else if (document.visibilityState === "visible") {
      if (this.shouldResumeOnVisible && !this.active) {
        this.start();
      }
    }
  }

  _emitState(isActive) {
    if (typeof this.onStateChange === "function") {
      this.onStateChange(isActive);
    }
  }

  destroy() {
    this.stop();
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this._onVisibilityChange);
    }
  }
}
