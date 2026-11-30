/**
 * Depois de um envio com erro, leva o foco ao primeiro campo inválido (WCAG 3.3.1): quem usa teclado ou leitor
 * de tela não precisa procurar o erro. Chame logo após `setErrors`; espera o React pintar `aria-invalid`.
 * Se o foco mudou antes do próximo frame (a pessoa já clicou ou digitou em outro campo), não o rouba.
 */
export function focusFirstInvalid(form: HTMLFormElement | null): void {
  if (!form) return
  const focusedAtSubmit = document.activeElement
  requestAnimationFrame(() => {
    if (document.activeElement !== focusedAtSubmit) return
    form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  })
}
