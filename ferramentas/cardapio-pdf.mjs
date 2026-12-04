// Gera, no build, o cardápio em PDF (dist/cardapio.pdf) a partir dos mesmos dados do editor (content/).
// Assim o PDF nunca fica desatualizado: mudou o preço no editor, o PDF muda junto na próxima publicação.
// PDF marcado (tagged), com idioma, título e ordem de leitura, para funcionar com leitor de tela.
// Fundo branco e poucas cores, para imprimir sem gastar tinta.
import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { reais, centavos } from '../src/calculo.js';
import { SABORES_PRONTOS } from '../src/copo.js';
import { normalizar, montarCardapio } from '../src/normalizar.js';
import { lerConteudo, raiz } from './conteudo.mjs';
import { horarioResumo } from './paginas.mjs';

const ROXO = '#40204F', NOITE = '#2A1233', SUAVE = '#5B3F68', LINHA = '#D9C3EA';
const r = v => reais(centavos(v)).replace(/ /g, ' ');
const fonte = f => fs.readFileSync(path.join(raiz, 'ferramentas/fontes-pdf', f));

export async function gerarCardapioPdf(destino) {
  const k = lerConteudo();
  const c = normalizar(montarCardapio(k.partes), SABORES_PRONTOS);
  const l = k.loja;
  const site = l.site.endsWith('/') ? l.site : l.site + '/';
  const demo = l.fotosIlustrativas !== false;
  const hoje = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

  const doc = new PDFDocument({
    size: 'A4', margins: { top: 48, bottom: 56, left: 56, right: 56 },
    tagged: true, lang: 'pt-BR', displayTitle: true, pdfVersion: '1.7',
    info: { Title: `Cardápio — ${l.nome}`, Author: l.nome, Subject: 'Cardápio para imprimir ou mandar pelo WhatsApp' },
    bufferPages: true
  });
  const saida = fs.createWriteStream(destino);
  doc.pipe(saida);
  doc.registerFont('titulo', fonte('bricolage-grotesque-latin-800-normal.ttf'));
  doc.registerFont('subtitulo', fonte('bricolage-grotesque-latin-700-normal.ttf'));
  doc.registerFont('texto', fonte('dm-sans-latin-400-normal.ttf'));
  doc.registerFont('forte', fonte('dm-sans-latin-600-normal.ttf'));

  const L = doc.page.margins.left, W = doc.page.width - L - doc.page.margins.right;
  const raizDoc = doc.struct('Document');
  doc.addStructure(raizDoc);
  const bloco = (tipo, desenhar) => { const s = doc.struct(tipo, desenhar); raizDoc.add(s); return s; };
  const enfeite = desenhar => { doc.markContent('Artifact', { type: 'Layout' }); desenhar(); doc.endMarkedContent(); };
  const cabe = h => { if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage(); };

  // linha "nome ........ preço" (o preço vai no mesmo parágrafo, para o leitor de tela ler junto)
  const item = (nome, preco, descricao) => {
    cabe(descricao ? 40 : 22);
    const y = doc.y;
    bloco('P', () => {
      doc.font('forte').fontSize(11.5).fillColor(NOITE).text(nome, L, y, { width: W - 90, continued: false });
      doc.font('forte').fontSize(11.5).fillColor(ROXO).text(preco, L + W - 90, y, { width: 90, align: 'right' });
    });
    if (descricao) bloco('P', () => doc.font('texto').fontSize(10).fillColor(SUAVE).text(descricao, L, doc.y, { width: W - 100 }));
    doc.moveDown(0.45);
  };
  const secao = (titulo, nota) => {
    cabe(70);
    doc.moveDown(0.6);
    bloco('H2', () => doc.font('subtitulo').fontSize(17).fillColor(ROXO).text(titulo, L, doc.y, { width: W }));
    enfeite(() => { const y = doc.y + 2; doc.moveTo(L, y).lineTo(L + W, y).lineWidth(1).strokeColor(LINHA).stroke(); });
    doc.moveDown(0.5);
    if (nota) { bloco('P', () => doc.font('texto').fontSize(10).fillColor(SUAVE).text(nota, L, doc.y, { width: W })); doc.moveDown(0.4); }
  };

  // ---------- cabeçalho ----------
  const qr = await QRCode.toBuffer(site + '#acai', { margin: 1, width: 240, color: { dark: NOITE, light: '#FFFFFF' } });
  bloco('H1', () => doc.font('titulo').fontSize(30).fillColor(ROXO).text(l.nome, L, doc.y, { width: W - 110 }));
  bloco('P', () => doc.font('texto').fontSize(11).fillColor(NOITE).text(k.textos?.inicio?.texto ?? '', L, doc.y + 4, { width: W - 110 }));
  bloco('P', () => doc.font('texto').fontSize(10).fillColor(SUAVE).text(`${l.endereco}\n${horarioResumo(l)}\nPedidos pelo site ou pelo WhatsApp ${l.whatsappTexto}`, L, doc.y + 6, { width: W - 110 }));
  raizDoc.add(doc.struct('Figure', { alt: `QR code que abre o cardápio no site ${site}` }, () => doc.image(qr, L + W - 92, 48, { width: 92 })));
  bloco('P', () => doc.font('texto').fontSize(8).fillColor(SUAVE).text('Aponte a câmera para pedir pelo site', L + W - 100, 144, { width: 100, align: 'center' }));
  doc.y = Math.max(doc.y, 170);

  // ---------- cardápio ----------
  secao('Açaí da casa', k.textos?.acai?.tamanho || null);
  for (const a of c.acai) item(a.nome, r(a.preco), a.descricao);

  const m = c.montador;
  secao('Monte o seu açaí', `${m.toppingsGratis} toppings inclusos. Do ${m.toppingsGratis + 1}º em diante, e cada adicional: ${r(m.precoExtra)}.`);
  for (const t of m.tamanhos) item(`Copo de ${t.ml} ml`, r(t.preco));
  const listaNomes = (rotulo, xs) => { cabe(36); bloco('P', () => { doc.font('forte').fontSize(10.5).fillColor(NOITE).text(rotulo + ': ', L, doc.y, { width: W, continued: true }).font('texto').fillColor(SUAVE).text(xs.map(x => x.nome).join(', ') + '.'); }); doc.moveDown(0.35); };
  listaNomes('Bases', m.bases);
  listaNomes('Toppings', m.toppings);
  if (m.adicionais?.length) listaNomes(`Adicionais (${r(m.precoExtra)} cada)`, m.adicionais);

  const g = c.gelato;
  secao('Gelato', `1 sabor pelo preço do sabor · 2 sabores ${r(g.doisSabores)} · 3 sabores ${r(g.tresSabores)}. ${g.nota ?? ''}`.trim());
  for (const s of g.sabores) item(s.nome, r(s.preco));

  secao('Milkshakes', c.milkshakes.tamanho ? `Copo de ${c.milkshakes.tamanho}.` : null);
  for (const s of c.milkshakes.itens) item(s.nome, r(s.preco), s.descricao);

  secao('Combos', c.combos.regra);
  for (const s of c.combos.itens) item(s.nome, r(s.preco), s.descricao);

  secao('Bebidas');
  for (const b of c.bebidas) item(b.nome, r(b.preco));

  // ---------- fim ----------
  cabe(60);
  doc.moveDown(1);
  bloco('P', () => doc.font('texto').fontSize(9).fillColor(SUAVE).text(
    `Preços de ${hoje}. Promoções do dia e itens esgotados: confira no site (${site.replace(/^https:\/\//, '').replace(/\/$/, '')}).` +
    (demo ? ' Site demonstrativo: a JAMBO é uma marca fictícia, feita por Letícia Beatriz para o portfólio.' : ''), L, doc.y, { width: W }));

  // número da página em todas (decorativo para o leitor de tela)
  const paginas = doc.bufferedPageRange();
  for (let i = 0; i < paginas.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // o número fica abaixo da margem sem criar página nova
    enfeite(() => doc.font('texto').fontSize(8).fillColor(SUAVE).text(`${l.nome} · página ${i + 1} de ${paginas.count}`, L, doc.page.height - 36, { width: W, align: 'center', lineBreak: false }));
  }
  raizDoc.end();
  doc.end();
  await new Promise((ok, erro) => { saida.on('finish', ok); saida.on('error', erro); });
}
