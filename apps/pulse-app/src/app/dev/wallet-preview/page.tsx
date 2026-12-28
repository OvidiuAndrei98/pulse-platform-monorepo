import { notFound } from "next/navigation";
import QRCode from "qrcode";
import styles from "./wallet.module.css";

export default async function WalletPreview() {
  if (process.env.NODE_ENV !== "development") notFound();
  const image = await QRCode.toDataURL("SPOTTR:WALLET:TEST", {
    margin: 4, width: 580, errorCorrectionLevel: "M",
  });
  return (
    <main className={styles.stage}>
      <article className={styles.ticket}>
        <header><strong>SPOTTR</strong><span>TEST · Fără acces</span></header>
        <h1>After Dark</h1>
        <p>Hala Laminor · București</p>
        <dl>
          <div><dt>Data</dt><dd>20 dec.</dd></div>
          <div><dt>Acces</dt><dd>22:00</dd></div>
          <div><dt>Începe</dt><dd>23:00</dd></div>
        </dl>
        <div className={styles.code}>
          <strong>General</strong>
          {/* This QR contains only a deliberately invalid, synthetic test label. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image} alt="Cod QR de test, fără drept de intrare" />
          <small>TEST · DEMO · ONLY</small>
        </div>
        <button type="button" disabled>Wallet · Demo</button>
      </article>
      <p>Previzualizare internă. Aspectul final depinde de dispozitiv.</p>
    </main>
  );
}
