/* Cofrinho: leitor de QR de NFC-e (RS) e saídas parceladas.
   Carregado pelo index.html (ver aplicar-patch.js). */

/* Proxy CORS: o navegador não consegue abrir a página da SEFAZ direto.
   Troque pelo seu Worker (worker-nfce.js). {url} vira a URL da nota. */
const PROXY = "https://purple-hall-6058.joaovitor01217575.workers.dev/?url={url}";
const JSQR = ["jsQR.js", "https://cdnjs.cloudflare.com/ajax/libs/jsQR/1.4.0/jsQR.min.js"];

const $ = s => document.querySelector(s);
const cv = document.createElement("canvas"), cx = cv.getContext("2d", { willReadFrequently: true });
let C, stream, timer, lendo = false, modoX = "", bd = null;
try { if ("BarcodeDetector" in window) bd = new BarcodeDetector({ formats: ["qr_code"] }); } catch (e) {}

const carregarJsQR = () => window.jsQR ? Promise.resolve() : JSQR.reduce((p, src) => p.catch(() => new Promise((ok, no) => {
  const s = document.createElement("script"); s.src = src;
  s.onload = () => window.jsQR ? ok() : no(); s.onerror = no; document.head.appendChild(s);
})), Promise.reject());

async function decodificar(src, w, h, rapido) {
  if (bd) { try { const r = await bd.detect(src); if (r[0]) return r[0].rawValue; } catch (e) {} }
  if (window.jsQR) {
    cv.width = w; cv.height = h; cx.drawImage(src, 0, 0, w, h);
    const d = cx.getImageData(0, 0, w, h), c = jsQR(d.data, w, h, { inversionAttempts: rapido ? "dontInvert" : "attemptBoth" });
    return c ? c.data : null;
  }
  return null;
}

/* ============ NOTA: usa o consultarNota.js sem alterar ============ */
async function lerNota(texto) {
  const consultar = window.consultarNota, url = consultar.montarUrl(texto);
  const f0 = window.fetch;
  window.fetch = (u, o = {}) => f0(u, { signal: o.signal }); /* sem User-Agent: evita preflight CORS */
  let nota;
  try {
    try { nota = await consultar(url); }
    catch (e) { if (!PROXY) throw e; nota = await consultar(PROXY.replace("{url}", encodeURIComponent(url))); }
  } finally { window.fetch = f0; }
  return resumo(nota);
}

function resumo(n) {
  const t = n.textoCompleto || "", L = t.split("\n");
  const din = r => (t.match(new RegExp(r + "[^\\d\\n]{0,20}\\n?[^\\d\\n]{0,6}(\\d{1,3}(?:\\.\\d{3})*,\\d{2})", "i")) || [])[1];
  const v = din("valor a pagar") || din("valor total");
  const valor = v ? Number(v.replace(/\./g, "").replace(",", ".")) : n.totais.valorTotal;
  const dm = t.match(/emiss[aã]o\s*:?\s*(\d{2})\/(\d{2})\/(\d{4})/i) || t.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  const i = L.findIndex(l => /CNPJ/i.test(l));
  const nome = n.emitente.nomeFantasia || (i > 0 ? L[i - 1] : "") || n.emitente.razaoSocial || "";
  return { valor: valor || "", data: dm ? `${dm[3]}-${dm[2]}-${dm[1]}` : "", nome: nome.trim().slice(0, 60), chave: n.identificacao.chaveAcesso || "" };
}

/* ============ TELAS ============ */
const msgQr = (t, e) => { const m = $("#qrmsg"); m.textContent = t; m.className = e ? "erro" : ""; m.style.color = e ? "var(--rose)" : ""; };
const chips = sel => Object.entries(C.catsAtivas("saida")).map(([k, [e, n]]) =>
  `<label class="cp"><input type="radio" name="categoria" value="${k}" required${k === sel ? " checked" : ""}><span>${C.esc(e)} ${C.esc(n)}</span></label>`).join("");
const ultima = () => { try { return localStorage.getItem("cofrinho:catqr") || "compras"; } catch (e) { return "compras"; } };

function abrirX(html, modo) { modoX = modo; $("#fx").innerHTML = html; if (!$("#dlgx").open) $("#dlgx").showModal(); }

const erroCamera = e => e.name === "NotAllowedError" ? "Permissão da câmera negada. Libere nas configurações do navegador."
  : e.name === "NotFoundError" ? "Não achei nenhuma câmera."
  : e.name === "NotReadableError" ? "A câmera está em uso por outro app."
  : `Não consegui usar a câmera (${e.name || e.message}). Envie uma foto ou digite.`;

let cams = [], camIdx = 0, trilha = null;
const ULTRA = /ultra|wide|angular|0[.,]5/i, FRENTE = /front|frontal|user|selfie/i;

function pararStream() { if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; trilha = null; }
const aplicarZoom = v => { try { trilha.applyConstraints({ advanced: [{ zoom: +v }] }); } catch (e) {} };

function ajustarZoom() {
  const z = $("#qrzoom"); let c = {};
  try { c = trilha.getCapabilities ? trilha.getCapabilities() : {}; } catch (e) {}
  try { if (c.focusMode && c.focusMode.includes("continuous")) trilha.applyConstraints({ advanced: [{ focusMode: "continuous" }] }); } catch (e) {}
  if (!c.zoom) { z.hidden = true; return; }
  z.min = c.zoom.min; z.max = c.zoom.max; z.step = c.zoom.step || 0.1;
  const ini = Math.min(c.zoom.max, Math.max(c.zoom.min, c.zoom.min < 1 ? 1 : 2));
  z.value = ini; z.hidden = false; aplicarZoom(ini);
}

async function ligarCamera(id) {
  pararStream();
  const base = { width: { ideal: 1920 }, height: { ideal: 1080 } };
  const vid = id ? { ...base, deviceId: { exact: id } } : { ...base, facingMode: { ideal: "environment" } };
  try { stream = await navigator.mediaDevices.getUserMedia({ video: vid, audio: false }); }
  catch (e) { if (e.name === "NotAllowedError" || e.name === "SecurityError") throw e; stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); }
  if (!lendo) { pararStream(); return; }
  trilha = stream.getVideoTracks()[0];
  const v = $("#dlgqr video"); v.srcObject = stream; await v.play(); ajustarZoom();
}

async function abrirScanner() {
  if (!C.aberto() || !C.db) return C.toast("Aguarde, ainda estou carregando");
  const d = $("#dlgqr"), v = d.querySelector("video");
  msgQr("Abrindo a câmera…"); d.showModal(); lendo = true; carregarJsQR().catch(() => {});
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return msgQr("Este navegador não libera a câmera aqui. Use a foto ou digite.", 1);
  try {
    await ligarCamera(); if (!lendo) return;
    /* prefere a câmera principal: a grande angular tem foco curto e não lê QR pequeno no papel */
    try {
      cams = (await navigator.mediaDevices.enumerateDevices()).filter(x => x.kind === "videoinput" && !FRENTE.test(x.label));
      const atual = trilha.getSettings().deviceId;
      if (ULTRA.test(trilha.label)) { const m = cams.find(x => !ULTRA.test(x.label) && x.deviceId !== atual); if (m) await ligarCamera(m.deviceId); }
      camIdx = Math.max(0, cams.findIndex(x => x.deviceId === trilha.getSettings().deviceId));
    } catch (e) {}
    if (!lendo) return;
    msgQr("Aponte para o QR Code, a uns 15 cm"); loop(v);
  } catch (e) { console.error(e); msgQr(erroCamera(e), 1); }
}

async function trocarCamera() {
  if (cams.length < 2) return msgQr("Só achei uma câmera traseira. Use o zoom ou a foto.", 1);
  camIdx = (camIdx + 1) % cams.length;
  try { await ligarCamera(cams[camIdx].deviceId); msgQr(`Câmera ${camIdx + 1} de ${cams.length}: ${cams[camIdx].label || "sem nome"}`); }
  catch (e) { msgQr(erroCamera(e), 1); }
}

async function loop(v) {
  if (!lendo) return;
  if (v.readyState >= 2 && v.videoWidth) {
    const k = Math.min(1, 1280 / v.videoWidth), t = await decodificar(v, Math.round(v.videoWidth * k), Math.round(v.videoHeight * k), true);
    if (t && lendo) { fecharScanner(); navigator.vibrate && navigator.vibrate(80); return processar(t); }
  }
  timer = setTimeout(() => loop(v), 250);
}

function fecharScanner() {
  lendo = false; clearTimeout(timer); pararStream();
  if ($("#dlgqr").open) $("#dlgqr").close();
}

async function daFoto(file) {
  if (!file) return;
  try {
    await carregarJsQR().catch(() => {});
    const b = await createImageBitmap(file), k = Math.min(1, 1400 / Math.max(b.width, b.height));
    const t = await decodificar(b, Math.round(b.width * k), Math.round(b.height * k));
    if (t) { fecharScanner(); processar(t); } else msgQr("Não achei QR Code nessa foto. Tente outra.", 1);
  } catch (e) { msgQr("Não consegui abrir essa foto.", 1); }
}

async function processar(texto) {
  texto = String(texto).trim();
  const chave = (texto.match(/\d{44}/) || [])[0] || "";
  if (/^https?:\/\//i.test(texto) ? !/^https?:\/\/[^/]*sefaz\.rs\.gov\.br/i.test(texto) : !chave) return C.toast("Esse QR Code não é de uma nota do RS");
  C.toast("Lendo a nota…");
  let r = { valor: "", data: "", nome: "", chave }, aviso = "";
  try { r = await lerNota(texto); if (!r.chave) r.chave = chave; } catch (e) { console.error(e); aviso = "Não consegui ler os dados da nota. Preencha à mão."; }
  formNota(r, aviso);
}

function formNota(r, aviso) {
  const ab = C.aberto(); let data = r.data || C.HOJE;
  if (data < ab.inicio) { aviso = (aviso ? aviso + " " : "") + "A data da nota cai em período fechado; usei o início do período aberto."; data = ab.inicio; }
  abrirX(`<h2>Nota fiscal 🧾</h2>${aviso ? `<p class="aviso">${C.esc(aviso)}</p>` : ""}
<label>Estabelecimento<input name="descricao" maxlength="60" value="${C.esc(r.nome || "")}" placeholder="Nome do estabelecimento"></label>
<label>Valor<input name="valor" type="number" step="0.01" min="0.01" required inputmode="decimal" value="${r.valor || ""}" placeholder="0,00"></label>
<label>Data<input name="data" type="date" required min="${ab.inicio}" value="${data}"></label>
<div class="chips">${chips(ultima())}</div><input type="hidden" name="chave" value="${C.esc(r.chave || "")}">
<div class="fim"><button type="button" class="btn sm" data-xc>Cancelar</button><button class="btn sm pink">Salvar saída</button></div>`, "nota");
}

/* ============ PARCELADO ============ */
function parcelas(total, n, venc, fechada) {
  const ab = C.aberto(), c = Math.round(total * 100), base = Math.floor(c / n), resto = c - base * n, h = new Date(C.HOJE + "T12:00:00");
  return Array.from({ length: n }, (_, i) => {
    const t = new Date(h.getFullYear(), h.getMonth() + (fechada ? 1 : 0) + i, 1), dim = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
    const d = C.iso(t.getFullYear(), t.getMonth(), Math.min(venc, dim));
    return { valor: (base + (i < resto ? 1 : 0)) / 100, data: d < ab.inicio ? ab.inicio : d, ajustada: d < ab.inicio };
  });
}

let fechadaManual = false;
function abrirParcelado() {
  if (!C.aberto() || !C.db) return C.toast("Aguarde, ainda estou carregando");
  fechadaManual = false;
  abrirX(`<h2>Saída parcelada 💳</h2>
<label>Valor total<input name="valor" type="number" step="0.01" min="0.01" required inputmode="decimal" placeholder="0,00"></label>
<div class="f3" style="grid-template-columns:1fr 1fr"><label>Parcelas<input name="n" type="number" min="2" max="48" step="1" required value="2"></label>
<label>Dia do vencimento<input name="venc" type="number" min="1" max="31" step="1" required placeholder="Ex.: 10"></label></div>
<label class="chk"><input type="checkbox" name="fechada"> A fatura já fechou (começar no próximo mês)</label>
<div class="chips">${chips("")}</div>
<label>Descrição (opcional)<input name="descricao" maxlength="48" placeholder="Ex.: notebook"></label>
<div id="prev" class="note"></div>
<div class="fim"><button type="button" class="btn sm" data-xc>Cancelar</button><button class="btn sm pink">Salvar parcelas</button></div>`, "parc");
}

function previa() {
  const f = $("#fx"); if (modoX !== "parc") return;
  const v = +f.valor.value, n = Math.round(+f.n.value), venc = Math.round(+f.venc.value);
  if (!(v > 0) || n < 2 || n > 48 || venc < 1 || venc > 31) { $("#prev").textContent = ""; return; }
  $("#prev").innerHTML = parcelas(v, n, venc, f.fechada.checked).map((p, i) =>
    `${i + 1}/${n}: ${p.data.slice(8)}/${p.data.slice(5, 7)}/${p.data.slice(0, 4)}, ${C.R(p.valor)}${p.ajustada ? " (ajustada ao período aberto)" : ""}`).join("<br>");
}

/* ============ EVENTOS ============ */
document.addEventListener("submit", async e => {
  if (e.target.id !== "fx") return; e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target)), ab = C.aberto(), db = C.db;
  if (!db || !ab) return;
  try {
    if (modoX === "nota") {
      if (f.data < ab.inicio) return C.toast("Esse dia já está em um período fechado");
      if (f.chave && C.S.saida.some(m => m.nfceChave === f.chave) && !confirm("Essa nota já foi lançada. Lançar de novo?")) return;
      const id = "nfce-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      await db.set("saidas", id, { ...C.mov("saida", +f.valor, f.categoria, f.data, (f.descricao || "").trim(), "qr", id), nfceChave: f.chave || null });
      try { localStorage.setItem("cofrinho:catqr", f.categoria); } catch (x) {}
      C.foco(f.data); C.toast("Saída da nota salva!");
    } else if (modoX === "parc") {
      const n = Math.round(+f.n), venc = Math.round(+f.venc), g = Date.now().toString(36);
      const ps = parcelas(+f.valor, n, venc, !!f.fechada), nome = (f.descricao || "").trim() || "Compra parcelada";
      await db.lote(ps.map((p, i) => { const id = `parc-${g}-${i + 1}`;
        return ["saidas", id, { ...C.mov("saida", p.valor, f.categoria, p.data, `${nome} (${i + 1}/${n})`, "parcela", id), parcelaGrupo: g, parcelaNum: i + 1, parcelaTotal: n }]; }));
      C.foco(ps[0].data); C.toast(`${n} parcelas salvas!`);
    }
    $("#dlgx").close(); C.hop(); C.ir("cal");
  } catch (x) { console.error(x); C.toast("Não consegui salvar"); }
});

export function iniciar(ctx) {
  C = ctx;
  document.body.insertAdjacentHTML("beforeend", `
<dialog id="dlgqr"><div style="display:grid;gap:12px"><h2 style="font-size:1.6rem">Ler nota 📷</h2>
<div class="qrbox"><video playsinline muted></video><i class="qrmira"></i></div><input type="range" id="qrzoom" hidden aria-label="Zoom" style="padding:0;border:0"><p id="qrmsg" style="min-height:1.5em;text-align:center"></p>
<div class="btns"><label class="btn sm butter" style="display:inline-block;cursor:pointer">🖼️ Foto<input type="file" accept="image/*" hidden></label>
<button type="button" class="btn sm mint" data-xc="cam">🔄 Câmera</button>
<button type="button" class="btn sm" data-xc="chave">⌨️ Digitar</button><button type="button" class="btn sm pink" data-xc="fechar">Fechar</button></div></div></dialog>
<dialog id="dlgx"><form id="fx"></form></dialog>`);
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-qr],[data-parc],[data-xc]"); if (!b) return;
    if ("qr" in b.dataset) abrirScanner();
    else if ("parc" in b.dataset) abrirParcelado();
    else if (b.dataset.xc === "fechar") fecharScanner();
    else if (b.dataset.xc === "cam") trocarCamera();
    else if (b.dataset.xc === "chave") { const t = prompt("Cole a chave de 44 dígitos ou o link do QR Code:"); if (t) { fecharScanner(); processar(t); } }
    else $("#dlgx").close();
  });
  $("#dlgqr").addEventListener("close", fecharScanner);
  $("#qrzoom").addEventListener("input", e => aplicarZoom(e.target.value));
  $("#dlgqr input[type=file]").addEventListener("change", e => { daFoto(e.target.files[0]); e.target.value = ""; });
  $("#fx").addEventListener("input", previa);
  $("#fx").addEventListener("change", e => {
    if (modoX !== "parc") return;
    if (e.target.name === "fechada") fechadaManual = true;
    if (e.target.name === "venc" && !fechadaManual) $("#fx").fechada.checked = +e.target.value > 0 && +e.target.value < +C.HOJE.slice(8);
    previa();
  });
}
