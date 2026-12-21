import { expect, type Locator } from "@playwright/test";

/** Un rol solo puede actuar sobre la etapa en curso, que arranca cerrada. */
export async function openCurrentStage(timeline: Locator) {
  const toggle = timeline.locator('button[data-current-stage="true"]');
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  // El botón ya tiene su tamaño final mientras su contenedor todavía lo recorta.
  // Esperá a que termine la transición de la grilla antes de intentar enviarlo.
  await toggle.evaluate(async button => {
    const panel = document.getElementById(button.getAttribute("aria-controls")!);
    if (!panel || panel.inert) throw new Error("La etapa no se abrió.");
    await Promise.all(panel.getAnimations().map(animation => animation.finished));
  });
}
