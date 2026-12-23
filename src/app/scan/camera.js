// The camera that reads labels.
import { $ } from "../base/dom.js";
import { SC } from "../base/state.js";
import { handleCode } from "./scan.js";

const Cam = { stream: null, timer: 0, det: null, busy: false, cv: null, torch: false };
function camNote(t) {
  $("#camNote").textContent = t || "";
}
export function camUi() {
  $("#cam").classList.toggle("off", !SC.camOn);
  // Light (the torch) only over a running camera that has one: never beside "No camera found" (QA item 17).
  $("#torch").hidden = !SC.camOn || !Cam.torch;
  $("#camToggle").textContent = SC.camOn ? "Stop camera" : "Start camera";
  if (!SC.camOn && !$("#camNote").textContent) camNote("Camera is off. Start it, type a code, or use a scanner gun.");
}
export async function camStart() {
  if (SC.camOn) return;
  camNote("Starting the camera…");
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    camNote("This browser can't use the camera here. Type the code, or open the site in Chrome or Safari.");
    return camUi();
  }
  try {
    Cam.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
  } catch (e) {
    camNote(
      e && e.name === "NotAllowedError"
        ? "Camera access is blocked. Allow the camera for this site in your browser settings, or type the code."
        : e && e.name === "NotFoundError"
          ? "No camera found. Type the code instead."
          : "The camera couldn't start here. Type the code instead.",
    );
    return camUi();
  }
  if ($("#scan").hidden) {
    camStop();
    return;
  }
  const v = $("#video");
  v.srcObject = Cam.stream;
  try {
    await v.play();
  } catch (e) {}
  SC.camOn = true;
  camNote("");
  camUi();
  if (!Cam.det && "BarcodeDetector" in window) {
    try {
      const f = await BarcodeDetector.getSupportedFormats();
      if (f.includes("qr_code")) Cam.det = new BarcodeDetector({ formats: ["qr_code"] });
    } catch (e) {}
  }
  if (!Cam.det && !window.jsQR)
    import("jsqr")
      .then(m => {
        window.jsQR = m.default;
      })
      .catch(() => camNote("The code reader couldn't load. Check the connection, or type the code."));
  const tr = Cam.stream.getVideoTracks()[0],
    caps = tr && tr.getCapabilities ? tr.getCapabilities() : {};
  Cam.torch = !!caps.torch;
  camUi();
  clearInterval(Cam.timer);
  Cam.timer = setInterval(scanFrame, 125);
}
export function camStop() {
  clearInterval(Cam.timer);
  Cam.timer = 0;
  if (Cam.stream) {
    Cam.stream.getTracks().forEach(t => t.stop());
    Cam.stream = null;
  }
  const v = $("#video");
  v.srcObject = null;
  SC.camOn = false;
  Cam.torch = false;
  $("#torch").setAttribute("aria-pressed", "false");
  camNote("");
  camUi();
}
// About 8 looks per second at the middle of the picture: quick to catch a label, easy on the battery.
async function scanFrame() {
  const v = $("#video");
  if (Cam.busy || !SC.camOn || v.readyState < 2) return;
  Cam.busy = true;
  try {
    let txt = null;
    if (Cam.det) {
      const r = await Cam.det.detect(v);
      if (r && r[0]) txt = r[0].rawValue;
    } else if (window.jsQR) {
      const vw = v.videoWidth,
        vh = v.videoHeight,
        side = Math.min(vw, vh) * 0.8,
        N = 420;
      if (!Cam.cv) {
        Cam.cv = document.createElement("canvas");
        Cam.cv.width = Cam.cv.height = N;
        Cam.cx = Cam.cv.getContext("2d", { willReadFrequently: true });
      }
      Cam.cx.drawImage(v, (vw - side) / 2, (vh - side) / 2, side, side, 0, 0, N, N);
      const im = Cam.cx.getImageData(0, 0, N, N),
        r = window.jsQR(im.data, N, N, { inversionAttempts: "dontInvert" });
      if (r) txt = r.data;
    }
    if (txt) handleCode(txt, "camera");
  } catch (e) {
  } finally {
    Cam.busy = false;
  }
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireCamera() {
  $("#torch").addEventListener("click", async () => {
    const b = $("#torch"),
      on = b.getAttribute("aria-pressed") !== "true",
      tr = Cam.stream && Cam.stream.getVideoTracks()[0];
    if (!tr) return;
    try {
      await tr.applyConstraints({ advanced: [{ torch: on }] });
      b.setAttribute("aria-pressed", String(on));
    } catch (e) {}
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && SC.camOn) {
      camStop();
      SC.resume = true;
    } else if (!document.hidden && SC.resume && !$("#scan").hidden) {
      SC.resume = false;
      camStart();
    }
  });
}
