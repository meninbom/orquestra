import { useMemo, useState } from "react";
import qrcode from "qrcode-generator";
import { Check, Copy, Smartphone, X } from "lucide-react";
import { ModalDialog } from "./ModalDialog";
import type { RelayStatus } from "./remoteHost";
import "./remote-connect.css";

/** QR code as one SVG path, drawn with React instead of injected markup. */
function QrCode({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const count = qr.getModuleCount();
    let d = "";
    for (let row = 0; row < count; row++) for (let col = 0; col < count; col++) if (qr.isDark(row, col)) d += `M${col + 4} ${row + 4}h1v1h-1z`;
    return { size: count + 8, path: d };
  }, [text]);
  return <svg className="remote-qr" viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label="QR code do controle remoto">
    <rect width={size} height={size} fill="#fff" />
    <path d={path} fill="#000" />
  </svg>;
}

type Props = { link: string; status: RelayStatus; remotes: number; onClose(): void; onDisconnect(): void };

export function RemoteConnectDialog({ link, status, remotes, onClose, onDisconnect }: Props) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); window.setTimeout(() => setCopied(false), 2000); } catch {}
  };
  const statusText = status !== "online"
    ? status === "offline" ? "Sem conexão com o servidor. Tentando de novo…" : "Conectando ao servidor…"
    : remotes > 0 ? (remotes === 1 ? "Celular conectado" : `${remotes} celulares conectados`) : "Aguardando o celular";
  return <ModalDialog label="Controlar pelo celular" onClose={onClose}>
    <div className="remote-connect">
      <div className="remote-connect-head">
        <span className="remote-connect-icon" aria-hidden="true"><Smartphone /></span>
        <div className="remote-connect-title">
          <h2>Controlar pelo celular</h2>
          <span>Passador de slides com notas e cronômetro</span>
        </div>
        <button type="button" className="remote-connect-close" onClick={onClose} aria-label="Fechar"><X aria-hidden="true" /></button>
      </div>
      <div className="remote-connect-code">
        <QrCode text={link} />
        <div className={`remote-connect-status${remotes > 0 ? " is-connected" : ""}`} role="status"><span aria-hidden="true" />{statusText}</div>
      </div>
      <ol className="remote-connect-steps">
        <li>Aponte a câmera do celular para o código.</li>
        <li>Abra o link que aparecer. Não precisa instalar nada.</li>
        <li>Use Avançar e Voltar, ou deslize para os lados.</li>
      </ol>
      <div className="remote-connect-link">
        <input readOnly value={link} aria-label="Link do controle remoto" onFocus={(event) => event.currentTarget.select()} />
        <button type="button" onClick={() => void copy()}>{copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copied ? "Copiado" : "Copiar"}</button>
      </div>
      <p className="remote-connect-note">Quem tiver este link passa os slides e lê as notas. Ele vale enquanto esta aba estiver aberta.</p>
      <div className="remote-connect-actions">
        <button type="button" className="remote-connect-off" onClick={onDisconnect}>Desligar controle</button>
        <button type="button" className="primary" onClick={onClose}>Pronto</button>
      </div>
    </div>
  </ModalDialog>;
}
