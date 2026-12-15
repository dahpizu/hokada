import { supportWhatsAppLink } from "../../shared/support.js";

// The WhatsApp logo, drawn inline so it works offline.
export function WhatsAppIcon({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.64.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.61-.92-2.21-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.21 3.07.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.62.71.23 1.36.2 1.87.12.57-.08 1.76-.72 2-1.41.25-.7.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35Z" />
      <path d="M12.04 2C6.53 2 2.06 6.46 2.06 11.97c0 1.76.46 3.48 1.34 4.99L2 22l5.17-1.36a9.95 9.95 0 0 0 4.87 1.24h.01c5.5 0 9.97-4.47 9.97-9.98A9.92 9.92 0 0 0 12.04 2Zm0 18.2h-.01a8.27 8.27 0 0 1-4.21-1.15l-.3-.18-3.07.8.82-2.99-.2-.31a8.24 8.24 0 0 1-1.27-4.4c0-4.57 3.72-8.29 8.3-8.29a8.24 8.24 0 0 1 8.28 8.3c0 4.57-3.72 8.22-8.34 8.22Z" />
    </svg>
  );
}

// Round WhatsApp button that opens a chat with HOKADA support.
export default function WhatsAppButton({ message, label = "Chat with HOKADA on WhatsApp", className = "" }) {
  return (
    <a
      className={`whatsapp-button ${className}`}
      href={supportWhatsAppLink(message)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={label}
    >
      <WhatsAppIcon />
    </a>
  );
}
