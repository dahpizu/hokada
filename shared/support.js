// HOKADA support line (WhatsApp and calls).
export const SUPPORT_PHONE_DISPLAY = "0906 318 2559";
export const SUPPORT_PHONE_INTERNATIONAL = "2349063182559";

export function supportWhatsAppLink(message = "Hello HOKADA, I need help.") {
  return `https://wa.me/${SUPPORT_PHONE_INTERNATIONAL}?text=${encodeURIComponent(message)}`;
}
