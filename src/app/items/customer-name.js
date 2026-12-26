// "Did you mean Harbor Glass?": asked when a form is saved with a customer that is nearly one the map already has, since
// a misspelled name is a new customer and its items don't show on the right customer's page.
import { closeCustomer } from "../../storage.js";
import { esc } from "../base/dom.js";
import { SHIPPED } from "../base/item-lists.js";
import { inWarehouse } from "../lists/storage-report.js";

// The last name someone said is right as typed, with the one it was asked against: another name is asked about again.
let kept = "";

// box: the form's Customer box. id: the item being edited, whose own old name isn't offered back. then: what to do once
// it's answered. True when it asked, so the form must not save yet.
export function askCustomer(box, id, then) {
  const form = box.closest("form,.form"),
    typed = box.value.trim(),
    name = closeCustomer(
      typed,
      [...inWarehouse(), ...SHIPPED].filter(i => i.id !== id).map(i => i.customer),
    ),
    pair = `${typed}\n${name}`;
  form.querySelector(".didyou")?.remove();
  if (!name || pair === kept) return false;
  const el = document.createElement("div");
  el.className = "scard bad didyou";
  el.innerHTML = `<b class="big">Did you mean ${esc(name)}?</b><p>There is no customer called ${esc(typed)} yet.</p><div class="btns"><button class="btn go" type="button">Yes, use ${esc(name)}</button><button class="btn" type="button">No, ${esc(typed)} is new</button></div>`;
  const [yes, no] = el.querySelectorAll("button");
  const answer = v => {
    el.remove();
    box.value = v;
    box.dispatchEvent(new Event("input", { bubbles: true }));
    then();
  };
  yes.addEventListener("click", () => answer(name));
  no.addEventListener("click", () => {
    kept = pair;
    answer(typed);
  });
  // Typed again: the question was about the old name.
  box.addEventListener("input", () => el.remove(), { once: true });
  (box.closest(".g2") || box.closest("label")).after(el);
  yes.focus();
  return true;
}
