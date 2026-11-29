
'use strict';

// CONSULTA COMPLETA DE NFC-e - RS
// Node.js 18+ | Sem dependências externas

const URLS = {
  '43': 'https://www.sefaz.rs.gov.br/NFCE/NFCE-COM.aspx?p='
};

function montarUrl(entrada) {
  entrada = String(entrada || '').trim();

  if (/^https?:\/\//i.test(entrada)) return entrada;

  const chave = (entrada.match(/\d{44}/) || [])[0];

  if (!chave) {
    throw new Error('Chave inválida. Informe 44 dígitos ou a URL do QR Code.');
  }

  const base = URLS[chave.slice(0, 2)];

  if (!base) {
    throw new Error('Estado não suportado: ' + chave.slice(0, 2));
  }

  const parametros = entrada.includes('|')
    ? entrada
    : `${chave}|2|1|1`;

  return base + encodeURIComponent(parametros).replace(/%7C/gi, '|');
}

function decodificarHtml(s) {
  const entidades = {
    nbsp: ' ',
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    '#39': "'"
  };

  return String(s || '').replace(
    /&([a-z]+|#\d+|#x[\da-f]+);/gi,
    (m, e) => {
      if (e[0] === '#') {
        const n = e[1].toLowerCase() === 'x'
          ? parseInt(e.slice(2), 16)
          : parseInt(e.slice(1), 10);

        return Number.isFinite(n) ? String.fromCodePoint(n) : m;
      }

      return entidades[e.toLowerCase()] ?? m;
    }
  );
}

function limparTexto(html) {
  return decodificarHtml(
    String(html)
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?\s*>/gi, '\n')
      .replace(/<\/(p|div|tr|li|h[1-6]|table|section)>/gi, '\n')
      .replace(/<[^>]*>/g, ' ')
  )
    .replace(/[\t\r ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function normalizar(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

function primeiro(texto, regexes) {
  for (const re of regexes) {
    const m = texto.match(re);
    if (m && m[1]) return normalizar(m[1]);
  }

  return null;
}

function numeroBR(v) {
  if (v == null) return null;

  const s = String(v)
    .replace(/R\$\s*/i, '')
    .replace(/\s/g, '');

  if (/^-?\d{1,3}(\.\d{3})*,\d{2}$/.test(s) ||
      /^-?\d+,\d{2}$/.test(s)) {
    return Number(s.replace(/\./g, '').replace(',', '.'));
  }

  if (/^-?\d+\.\d{2}$/.test(s)) return Number(s);

  return null;
}

function valorAposRotulo(texto, rotulos) {
  for (const rotulo of rotulos) {
    const re = new RegExp(
      '(?:^|\\n|\\s)' + rotulo +
      '\\s*:?\\s*(?:R\\$\\s*)?([^\\n]{1,100})',
      'i'
    );

    const m = texto.match(re);

    if (m) {
      const candidato = m[1].split(/\s{2,}/)[0].trim();
      if (candidato) return candidato;
    }
  }

  return null;
}

function extrairLinhasTabela(html) {
  const tabelas = [];

  for (const tm of html.matchAll(
    /<table\b[^>]*>([\s\S]*?)<\/table>/gi
  )) {
    const linhas = [];

    for (const tr of tm[1].matchAll(
      /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi
    )) {
      const celulas = [
        ...tr[1].matchAll(
          /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi
        )
      ].map(x => limparTexto(x[1]));

      if (celulas.some(Boolean)) linhas.push(celulas);
    }

    if (linhas.length) tabelas.push(linhas);
  }

  return tabelas;
}

function extrairProdutos(tabelas) {
  const produtos = [];

  for (const tabela of tabelas) {
    const cabecalho = (tabela[0] || []).join(' ').toLowerCase();

    if (![
      'descrição',
      'produto',
      'código',
      'qtd',
      'quantidade'
    ].some(x => cabecalho.includes(x))) continue;

    for (const linha of tabela.slice(1)) {
      const texto = linha.join(' ').trim();

      if (!texto || /valor total|qtd\. total|subtotal/i.test(texto)) {
        continue;
      }

      produtos.push({
        descricao: linha[0] || null,
        colunas: linha
      });
    }
  }

  return produtos;
}

function extrairNota(html, url) {
  const texto = limparTexto(html);
  const tabelas = extrairLinhasTabela(html);

  const chave =
    primeiro(texto, [
      /(?:chave de acesso|chave de consulta)\s*:?\s*([\d\s]{44,60})/i
    ])?.replace(/\D/g, '').slice(0, 44) ||
    ((url.match(/\d{44}/) || [])[0] ?? null);

  return {
    consulta: {
      url,
      consultadoEm: new Date().toISOString()
    },

    identificacao: {
      chaveAcesso: chave,
      numero: primeiro(texto, [
        /(?:n[uú]mero|n[º°.]?)\s*(?:da\s*)?(?:nota|NFC-e)\s*:?\s*(\d+)/i
      ]),
      serie: primeiro(texto, [/s[eé]rie\s*:?\s*(\d+)/i]),
      modelo: primeiro(texto, [/modelo\s*:?\s*(\d+)/i]),
      protocolo: primeiro(texto, [
        /(?:protocolo de autoriza[cç][aã]o|protocolo)\s*:?\s*([\d]{10,})/i
      ]),
      situacao: primeiro(texto, [
        /(?:situa[cç][aã]o|status)\s*:?\s*([^\n]+)/i
      ]),
      tipoEmissao: primeiro(texto, [
        /tipo de emiss[aã]o\s*:?\s*([^\n]+)/i
      ])
    },

    emitente: {
      razaoSocial: primeiro(texto, [
        /(?:raz[aã]o social|nome empresarial)\s*:?\s*([^\n]+)/i
      ]),
      nomeFantasia: primeiro(texto, [
        /nome fantasia\s*:?\s*([^\n]+)/i
      ]),
      cnpj: primeiro(texto, [
        /CNPJ\s*:?\s*([\d./-]{14,18})/i
      ]),
      inscricaoEstadual: primeiro(texto, [
        /(?:inscri[cç][aã]o estadual|IE)\s*:?\s*([\d./-]+)/i
      ]),
      endereco: primeiro(texto, [
        /(?:endere[cç]o do emitente|endere[cç]o)\s*:?\s*([^\n]+)/i
      ])
    },

    consumidor: {
      nome: primeiro(texto, [
        /(?:consumidor|destinat[aá]rio)\s*:?\s*([^\n]+)/i
      ]),
      documento: primeiro(texto, [
        /(?:CPF|CNPJ)\s*:?\s*([\d./-]{11,18})/i
      ]),
      endereco: primeiro(texto, [
        /(?:endere[cç]o do consumidor|endere[cç]o do destinat[aá]rio)\s*:?\s*([^\n]+)/i
      ])
    },

    emissao: {
      dataHora: primeiro(texto, [
        /(?:data e hora da emiss[aã]o|emiss[aã]o)\s*:?\s*([^\n]+)/i
      ]),
      data: primeiro(texto, [
        /(?:data da emiss[aã]o|data de emiss[aã]o)\s*:?\s*(\d{2}\/\d{2}\/\d{4})/i
      ])
    },

    produtos: extrairProdutos(tabelas),

    totais: {
      valorProdutos: numeroBR(valorAposRotulo(texto, [
        'valor dos produtos',
        'valor total dos produtos'
      ])),
      desconto: numeroBR(valorAposRotulo(texto, [
        'desconto',
        'valor do desconto'
      ])),
      frete: numeroBR(valorAposRotulo(texto, [
        'valor do frete',
        'frete'
      ])),
      outrasDespesas: numeroBR(valorAposRotulo(texto, [
        'outras despesas',
        'acréscimos'
      ])),
      valorTotal:
        numeroBR(valorAposRotulo(texto, [
          'valor a pagar',
          'valor total',
          'total da nota'
        ])) ??
        numeroBR(primeiro(texto, [
          /vNF\s*[:=]?\s*(\d+\.\d{2})/i
        ]))
    },

    pagamento: {
      forma: primeiro(texto, [
        /(?:forma|meio) de pagamento\s*:?\s*([^\n]+)/i
      ]),
      valor: numeroBR(valorAposRotulo(texto, [
        'valor pago',
        'valor do pagamento'
      ])),
      troco: numeroBR(valorAposRotulo(texto, [
        'troco'
      ]))
    },

    informacoesAdicionais: primeiro(texto, [
      /(?:informa[cç][oõ]es complementares|dados adicionais)\s*:?\s*([\s\S]{1,1500})/i
    ]),

    textoCompleto: texto,
    tabelas
  };
}

async function consultarNota(entrada, opcoes = {}) {
  const url = montarUrl(entrada);

  const resposta = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml'
    },
    signal: AbortSignal.timeout(opcoes.timeout || 20000)
  });

  if (!resposta.ok) {
    throw new Error(
      `SEFAZ respondeu HTTP ${resposta.status} ${resposta.statusText}`
    );
  }

  const html = await resposta.text();
  const nota = extrairNota(html, url);

  if (!nota.textoCompleto) {
    throw new Error('Não foi possível extrair o texto da página.');
  }

  if (/não encontrada|documento inexistente|chave inválida/i.test(nota.textoCompleto)) {
    throw new Error('A SEFAZ indicou que a nota não foi encontrada ou a chave é inválida.');
  }

  return nota;
}

// Exportação para Node.js
module.exports = consultarNota;
module.exports.extrairNota = extrairNota;
module.exports.montarUrl = montarUrl;
