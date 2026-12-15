import { expect, type Locator } from "@playwright/test";

/** Un rol solo puede actuar sobre la etapa en curso, que arranca cerrada. */
export async function openCurrentStage(timeline: Locator) {
  const toggle = timeline.locator('button[data-current-stage="true"]');
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}
