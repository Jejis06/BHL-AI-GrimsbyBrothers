import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { Pairing } from "./api";

export function PairingView({ pairing }: { pairing: Pairing }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    void QRCode.toString(pairing.qr, { type: "svg", margin: 1, width: 260 }).then(setSvg);
  }, [pairing.qr]);
  return (
    <section>
      <h2>Parowanie telefonu</h2>
      <div className="qr">
        <div dangerouslySetInnerHTML={{ __html: svg }} />
        <div>
          <p>W aplikacji Wracamy na telefonie wybierz <b>Ustawienia → Połącz z opiekunem</b> i zeskanuj kod.</p>
          <p>Telefon musi być w tej samej sieci Wi-Fi co ten komputer.</p>
          <p>
            Adres: <code>{pairing.url}</code>
            <br />
            Token: <code>{pairing.token}</code>
          </p>
          <code className="payload">{pairing.qr}</code>
        </div>
      </div>
    </section>
  );
}
