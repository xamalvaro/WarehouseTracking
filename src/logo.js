// Shrinks a picture an admin chose for the company's logo (SU:2b), on the phone, to fit at the top of the map and in
// at most 100 KB (src/company.js). Loaded only when Choose logo is used. No Firebase here.
import { LOGO_MAX_BYTES, PICK_MAX_BYTES, goodLogo, logoBytes, logoSizes } from "./company.js";

// A problem the person can fix: its message is shown as it is.
export class LogoProblem extends Error {
  forPerson = true;
}

function load(file) {
  return new Promise((ok, no) => {
    const img = new Image(),
      url = URL.createObjectURL(file);
    img.onload = () => ok(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      no(new LogoProblem("This picture couldn't be read. Try a PNG or JPG file."));
    };
    img.src = url;
  });
}

// Returns the logo as a data URL (PNG, or WebP where the phone can make one and it is smaller), at most 100 KB.
export async function shrinkLogo(file) {
  if (!file) throw new LogoProblem("Choose a picture.");
  if (file.size > PICK_MAX_BYTES) throw new LogoProblem("This picture is over 10 MB. Choose a smaller one.");
  if (file.type && !/^image\//.test(file.type)) throw new LogoProblem("Choose a picture (a PNG or JPG file).");
  const img = await load(file);
  try {
    const sizes = logoSizes(img.naturalWidth, img.naturalHeight);
    if (!sizes.length) throw new LogoProblem("This picture couldn't be read. Try a PNG or JPG file.");
    for (const [w, h] of sizes) {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const g = c.getContext("2d");
      g.imageSmoothingQuality = "high";
      g.drawImage(img, 0, 0, w, h);
      // PNG keeps sharp edges and a see-through background; WebP (kept only if the phone really made one) is often
      // much smaller for a photo-like logo.
      const tries = [c.toDataURL("image/png"), c.toDataURL("image/webp", 0.9)].filter(u => goodLogo(u) && logoBytes(u) <= LOGO_MAX_BYTES);
      if (tries.length) return tries.sort((a, b) => a.length - b.length)[0];
    }
    throw new LogoProblem("This picture couldn't be made small enough. Try a simpler one.");
  } finally {
    URL.revokeObjectURL(img.src);
  }
}
