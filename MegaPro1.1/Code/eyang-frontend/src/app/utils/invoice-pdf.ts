import { Reservation } from '../services/estate.service';

export interface ConfigurableInvoiceData {
  invoice_number: string;
  show_logo?: boolean;
  issuer_name?: string;
  issuer_subtitle?: string;
  client_name: string;
  client_email: string;
  client_phone: string;
  estate_name: string;
  estate_location: string;
  room_label: string;
  check_in: string;
  check_out: string;
  monthly_rent: number;
  months: number;
  deposit: number;
  extra_fees: number;
  discount: number;
  payment_terms: string;
  contract_terms: string;
  note: string;
  handler_name: string;
  status_label: string;
  equipments_summary?: string[];
  characteristics_summary?: string[];
  included_services?: string[];
  selected_supplements_items?: { name: string; price: number }[];
  room_description?: string;
}

export function buildInvoiceFormFromBooking(
  booking: Reservation,
  existing?: Partial<ConfigurableInvoiceData> | null
): ConfigurableInvoiceData {
  const details = (booking as any).reservation_details_json || {};
  const roomCat = details.room_category || {};

  let defaultMonths = 1;
  if (booking.check_in && booking.check_out) {
    const d1 = new Date(booking.check_in);
    const d2 = new Date(booking.check_out);
    if (!isNaN(d1.getTime()) && !isNaN(d2.getTime()) && d2 > d1) {
      defaultMonths = Math.max(1, (d2.getFullYear() - d1.getFullYear()) * 12 + (d2.getMonth() - d1.getMonth()));
    }
  }

  const rent = Number(roomCat.price_per_month || roomCat.price || 0);
  const selSupps: { name: string; price: number }[] = (details.selected_supplements || []).map((s: any) => ({
    name: s.name || String(s),
    price: Number(s.price) || 0,
  }));
  const suppsMonthly = selSupps.reduce((sum, s) => sum + s.price, 0);
  const defaultContract = [
    '1. Le présent document vaut preuve officielle de réservation pour le logement désigné ci-dessus.',
    '2. Le locataire s’engage à régler le montant total selon les modalités convenues et à respecter le règlement intérieur de la cité.',
    '3. La caution est conservée à titre de garantie locative et restituée en fin de séjour sous réserve de l’état des lieux.'
  ].join('\n');

  const base: ConfigurableInvoiceData = {
    invoice_number: `FAC-${new Date().getFullYear()}-${String(booking.id).padStart(4, '0')}`,
    show_logo: true,
    issuer_name: 'Eyang Estate',
    issuer_subtitle: 'Facture, Contrat & Preuve de Réservation',
    client_name: booking.client_name || 'Client',
    client_email: booking.client_email || '',
    client_phone: booking.client_phone || '',
    estate_name: booking.estate_name || 'Cité',
    estate_location: booking.estate_location || '',
    room_label: `${booking.room_category_name || 'Chambre'}${(booking as any).room_number ? ' · ' + (booking as any).room_number : ''}`,
    check_in: booking.check_in || '',
    check_out: booking.check_out || '',
    monthly_rent: rent,
    months: defaultMonths,
    deposit: rent,
    extra_fees: suppsMonthly * defaultMonths,
    discount: 0,
    payment_terms: 'Paiement par Mobile Money ou en espèces auprès de la caisse.',
    contract_terms: defaultContract,
    note: booking.note || '',
    handler_name: (details.handler_name || '').trim(),
    status_label: (details.workflow_status || booking.status || 'ACCEPTED').toUpperCase() === 'PAID'
      ? 'PAYÉE — QUITTANCE CONFIRMÉE'
      : 'ACCEPTÉE — PREUVE DE RÉSERVATION',
    equipments_summary: [],
    characteristics_summary: [],
    included_services: [],
    selected_supplements_items: selSupps,
    room_description: roomCat.description || '',
  };

  return existing ? { ...base, ...existing } : base;
}

export function computeInvoiceTotal(f: ConfigurableInvoiceData): number {
  const rentTotal = (Number(f.monthly_rent) || 0) * Math.max(1, Number(f.months) || 1);
  return Math.max(0, rentTotal + (Number(f.deposit) || 0) + (Number(f.extra_fees) || 0) - (Number(f.discount) || 0));
}

function fmtDateFr(d?: string): string {
  if (!d) return '–';
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' });
}

function esc(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function openPrintableInvoicePdf(bookingId: number, f: ConfigurableInvoiceData): void {
  const total = computeInvoiceTotal(f).toLocaleString('fr-FR');
  const rentSub = ((Number(f.monthly_rent) || 0) * Math.max(1, Number(f.months) || 1)).toLocaleString('fr-FR');
  const contractLines = (f.contract_terms || '')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)
    .map(l => `<p style="margin:4px 0;">${esc(l)}</p>`)
    .join('');

  const proofCode = `RES-${bookingId}-${new Date().getFullYear()}`;
  const logoUrl = `${window.location.origin}/assets/images/logo.png`;
  const showLogo = f.show_logo !== false;
  const issuerName = esc(f.issuer_name || 'Eyang Estate');
  const issuerSub = esc(f.issuer_subtitle || 'Facture, Contrat & Preuve de Réservation');

  const html = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <title>${esc(f.invoice_number)} — ${esc(f.client_name)}</title>
  <style>
    @page { size: A4; margin: 16mm; }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0F172A; max-width: 740px; margin: 0 auto; padding: 20px; line-height: 1.45; }
    .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0F172A; padding-bottom: 14px; margin-bottom: 18px; }
    .hdr-brand { display: flex; align-items: center; gap: 12px; }
    .brand-logo { height: 42px; width: auto; object-fit: contain; border-radius: 6px; }
    .brand { font-size: 22px; font-weight: 800; letter-spacing: -0.02em; }
    .doc-sub { font-size: 11px; color: #475569; margin-top: 2px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; }
    .hdr-right { text-align: right; font-size: 12px; color: #475569; }
    .hdr-right strong { font-size: 14px; color: #0F172A; }
    .proof-pill { display: inline-block; margin-top: 6px; padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; background: #ECFDF5; color: #065F46; border: 1px solid #A7F3D0; }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 18px; }
    .box { border: 1px solid #E2E8F0; border-radius: 8px; padding: 11px 13px; background: #F8FAFC; font-size: 13px; }
    .box-lbl { font-size: 10px; font-weight: 700; text-transform: uppercase; color: #64748B; letter-spacing: 0.04em; margin-bottom: 4px; }
    .box strong { display: block; font-size: 14px; color: #0F172A; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 13px; }
    th, td { padding: 9px 10px; border-bottom: 1px solid #E2E8F0; text-align: left; }
    th { font-size: 10px; text-transform: uppercase; color: #64748B; background: #F8FAFC; letter-spacing: 0.04em; }
    td:last-child, th:last-child { text-align: right; }
    .total-row td { font-size: 15px; font-weight: 800; border-top: 2px solid #0F172A; border-bottom: none; padding-top: 12px; color: #0F172A; }
    .section { border: 1px solid #E2E8F0; border-radius: 8px; padding: 12px 14px; margin-bottom: 14px; font-size: 12px; color: #334155; }
    .section-title { font-size: 11px; font-weight: 800; text-transform: uppercase; color: #0F172A; letter-spacing: 0.04em; margin: 0 0 6px; }
    .proof-box { background: #F8FAFC; border: 1px dashed #94A3B8; border-radius: 8px; padding: 10px 14px; font-size: 12px; color: #334155; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: center; }
    .sigs { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 24px; }
    .sig-box { border-top: 1px solid #CBD5E1; padding-top: 8px; font-size: 11px; color: #64748B; min-height: 54px; }
  </style>
</head>
<body>
  <div class="hdr">
    <div class="hdr-brand">
      ${showLogo ? `<img src="${logoUrl}" alt="Eyang Estate" class="brand-logo" onerror="this.style.display='none'" />` : ''}
      <div>
        <div class="brand">${issuerName}</div>
        <div class="doc-sub">${issuerSub}</div>
      </div>
    </div>
    <div class="hdr-right">
      <strong>${esc(f.invoice_number)}</strong><br>
      Émise le ${new Date().toLocaleDateString('fr-FR')}<br>
      <span class="proof-pill">${esc(f.status_label)}</span>
    </div>
  </div>

  <div class="grid-2">
    <div class="box">
      <div class="box-lbl">Locataire / Client</div>
      <strong>${esc(f.client_name)}</strong>
      ${f.client_email ? `<div>${esc(f.client_email)}</div>` : ''}
      ${f.client_phone ? `<div>Tél : ${esc(f.client_phone)}</div>` : ''}
    </div>
    <div class="box">
      <div class="box-lbl">Logement &amp; Séjour</div>
      <strong>${esc(f.estate_name)}</strong>
      <div>${esc(f.room_label)}${f.estate_location ? ' · ' + esc(f.estate_location) : ''}</div>
      <div>Du ${fmtDateFr(f.check_in)} au ${fmtDateFr(f.check_out)} (${f.months} mois)</div>
    </div>
  </div>

  <table>
    <thead><tr><th>Désignation</th><th>Montant</th></tr></thead>
    <tbody>
      <tr><td>Loyer (${f.months} mois × ${Number(f.monthly_rent).toLocaleString('fr-FR')} FCFA)</td><td>${rentSub} FCFA</td></tr>
      ${f.deposit > 0 ? `<tr><td>Caution / Garantie locative</td><td>${Number(f.deposit).toLocaleString('fr-FR')} FCFA</td></tr>` : ''}
      ${f.extra_fees > 0 ? `<tr><td>Frais &amp; Suppléments${f.selected_supplements_items?.length ? ' (' + esc(f.selected_supplements_items.map(s => s.name).join(', ')) + ')' : ''}</td><td>${Number(f.extra_fees).toLocaleString('fr-FR')} FCFA</td></tr>` : ''}
      ${f.discount > 0 ? `<tr><td>Remise accordée</td><td>-${Number(f.discount).toLocaleString('fr-FR')} FCFA</td></tr>` : ''}
      <tr class="total-row"><td>Total à payer</td><td>${total} FCFA</td></tr>
    </tbody>
  </table>

  <div class="section">
    <div class="section-title">Modalités de paiement</div>
    <div>${esc(f.payment_terms)}</div>
    ${f.note ? `<div style="margin-top:6px;color:#475569;"><strong>Précisions :</strong> ${esc(f.note)}</div>` : ''}
  </div>

  ${(f.equipments_summary?.length || f.characteristics_summary?.length || f.included_services?.length || f.room_description) ? `
  <div class="section">
    <div class="section-title">Détails du logement, équipements &amp; services inclus</div>
    ${f.room_description ? `<div style="margin-bottom:6px;"><strong>Chambre :</strong> ${esc(f.room_description)}</div>` : ''}
    ${f.equipments_summary?.length ? `<div style="margin-bottom:4px;"><strong>Équipements &amp; Commodités :</strong> ${esc(f.equipments_summary.join(' · '))}</div>` : ''}
    ${f.characteristics_summary?.length ? `<div style="margin-bottom:4px;"><strong>Caractéristiques :</strong> ${esc(f.characteristics_summary.join(' · '))}</div>` : ''}
    ${f.included_services?.length ? `<div><strong>Services inclus :</strong> ${esc(f.included_services.join(' · '))}</div>` : ''}
  </div>` : ''}

  <div class="section">
    <div class="section-title">Clauses du contrat de réservation</div>
    ${contractLines}
  </div>

  <div class="proof-box">
    <div>
      <strong>Preuve officielle de réservation · Code ${proofCode}</strong><br>
      <span>Dossier #${bookingId}${f.handler_name ? ' · Validé par ' + esc(f.handler_name) : ''}</span>
    </div>
    <div style="text-align:right;font-weight:700;color:#0F172A;">${issuerName}</div>
  </div>

  <div class="sigs">
    <div class="sig-box">Signature du Locataire (${esc(f.client_name)})</div>
    <div class="sig-box">Cachet &amp; Signature Administration / Bailleur</div>
  </div>

  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=860,height=780');
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
  }
}
