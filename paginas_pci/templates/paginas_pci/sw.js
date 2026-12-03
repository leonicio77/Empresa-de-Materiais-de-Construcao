{% if codigo_fila %}{{ codigo_fila|safe }}
{% endif %}/**
 * Service Worker do componente paginas_pci (servido por service_worker_view).
 * Gerado como template: as URLs vêm de reverse()/static() e respeitam o
 * FORCE_SCRIPT_NAME do serviço.
 *
 * DOIS MODOS DE USO
 *
 * 1) Plugin (app hospedeira que já é PWA) — importe NA PRIMEIRA LINHA do SW
 *    da app, antes dos listeners dela:
 *
 *        importScripts('/<servico>/paginas-pci-sw.js');
 *
 *    e, no "activate" da app, não apague os caches do componente:
 *
 *        keys.filter((k) => k !== CACHE_NAME && !self.PaginasPCI.ehCacheDoComponente(k))
 *
 * 2) Autônomo (app sem SW próprio) — o shell registra
 *    paginas-pci-sw.js?autonomo=1 quando PAGINAS_PCI_SERVICE_WORKER = True.
 *
 * O QUE O COMPONENTE ASSUME (e tira do handler da app, via
 * stopImmediatePropagation):
 *   - navegações para páginas do componente sem permissão → cache primeiro,
 *     rede em segundo plano (offline-first);
 *   - navegações para páginas com permissão → rede primeiro (até
 *     TEMPO_REDE_RESTRITA_MS) e, sem resposta, o cache. Online, quem não pode
 *     recebe o 403 do servidor; offline, a casca confere a permissão no
 *     aparelho antes de mostrar (o cache é do aparelho, não do usuário);
 *   - arquivos do bundle React → cache primeiro;
 *   - JSON de página/menu → cache primeiro, rede em segundo plano;
 *   - dados de blocos (GET), ações (POST), token CSRF e dados/CSV das
 *     exibições (exibicao_pci) → sempre rede, sem
 *     cache no SW. O frontend guarda os dados no localStorage e trata a
 *     falta de rede; assim nenhum cache genérico da app devolve dados de
 *     outra página da tabela nem simula um POST bem-sucedido.
 *   - fila offline de formulários: o SW a esvazia no evento "sync"
 *     (Background Sync); o código vem de frontend/src/fila/sw.ts, embutido
 *     no topo deste arquivo.
 * Todo o resto segue para os listeners da app hospedeira.
 */

(() => {
    const VERSAO = '{{ cache_versao|escapejs }}';
    const PREFIXO_CACHE = 'paginas-pci-';
    const CACHE_NAME = PREFIXO_CACHE + VERSAO;
    const INDICE_URL = '{{ indice_url|escapejs }}';

    const PREFIXOS_SO_REDE = ['{{ prefixo_dados|escapejs }}', '{{ prefixo_acao|escapejs }}', '{{ prefixo_csrf|escapejs }}', '{{ url_eu|escapejs }}', '{{ url_preparar|escapejs }}'{% if prefixo_exibicao %}, '{{ prefixo_exibicao|escapejs }}'{% endif %}{% if prefixo_anoty %}, '{{ prefixo_anoty|escapejs }}'{% endif %}];
    const PREFIXOS_CACHE_PRIMEIRO = ['{{ prefixo_bundle|escapejs }}'];
    const PREFIXOS_REVALIDAR = ['{{ prefixo_api|escapejs }}'];

    const AUTONOMO = new URL(self.location.href).searchParams.has('autonomo');

    // Caminhos das páginas ativas, embutidos pelo Django: a decisão de
    // assumir uma navegação precisa ser síncrona, e o SW pode ser reiniciado
    // a qualquer momento. Criar/remover página no admin muda este script e
    // dispara a atualização do SW.
    const caminhosPaginas = new Set({{ caminhos_paginas|safe }});
    // Páginas com permissão (só os caminhos; o código da permissão não vem para cá).
    const caminhosRestritos = new Set({{ caminhos_restritos|safe }});
    const TEMPO_REDE_RESTRITA_MS = 3000;
    // Índice do usuário atual (páginas que ele pode abrir), guardado no
    // pré-cache: offline, separa "sem acesso" de "ainda não foi salva".
    const CHAVE_INDICE = new URL('paginas-pci-indice-do-usuario', self.registration.scope).href;

    function ehCacheDoComponente(nome) {
        return nome.startsWith(PREFIXO_CACHE);
    }

    function comecaCom(pathname, prefixos) {
        return prefixos.some((p) => pathname.startsWith(p));
    }

    /**
     * Resposta que ninguém vai ler: cancela o corpo. No Chrome, corpo não lido
     * prende a requisição, e com algumas presas o SW para de despachar as
     * outras (até de outros domínios): o install nunca terminava e o SW nunca
     * assumia o app, que offline caía na tela "Você está offline" do Chrome.
     */
    function descartar(response) {
        response?.body?.cancel().catch(() => {});
    }

    /** Só guarda respostas completas, sem redirect (ex.: para o login). */
    function podeGuardar(response, exigirMarca) {
        if (!response || !response.ok || response.redirected || response.type !== 'basic') return false;
        return !exigirMarca || response.headers.get('X-Paginas-PCI') === '1';
    }

    /**
     * Pré-cache: bundle + todas as páginas ativas. Páginas que exigem login
     * e voltam como redirect são ignoradas (tentadas de novo na próxima vez).
     */
    async function preCachear() {
        const indice = await (await fetch(INDICE_URL, { credentials: 'same-origin' })).json();
        const cache = await caches.open(CACHE_NAME);
        await guardarIndice(cache, indice.paginas || []);
        await Promise.allSettled([
            ...(indice.assets || []).map(async (url) => {
                if (await cache.match(url)) return;
                const r = await fetch(url);
                if (podeGuardar(r, false)) await cache.put(url, r);
                else descartar(r);
            }),
            ...(indice.paginas || []).map(async (url) => {
                // Antes do login (o SW instala na tela de entrar) volta o redirect
                // para o login: descartado; a casca pede o pré-cache de novo depois.
                const r = await fetch(url, { credentials: 'same-origin' });
                if (podeGuardar(r, true)) await cache.put(url, r);
                else descartar(r);
            }),
        ]);
    }

    async function guardarIndice(cache, paginas) {
        const caminhos = paginas.map((url) => new URL(url, self.location.href).pathname);
        await cache.put(CHAVE_INDICE, new Response(JSON.stringify(caminhos), {
            headers: { 'Content-Type': 'application/json' },
        }));
    }

    /**
     * Restrita que o usuário atual não pode abrir (fora do índice dele). Sem
     * índice guardado (troca de usuário sem rede), não dá para saber: false.
     */
    async function semAcesso(request) {
        const caminho = new URL(request.url).pathname;
        if (!caminhosRestritos.has(caminho)) return false;
        const cache = await caches.open(CACHE_NAME);
        const guardado = await cache.match(CHAVE_INDICE);
        if (!guardado) return false;
        try {
            return !(await guardado.json()).includes(caminho);
        } catch (e) {
            return false;
        }
    }

    async function limparVersoesAntigas() {
        const nomes = await caches.keys();
        await Promise.all(
            nomes.filter((n) => ehCacheDoComponente(n) && n !== CACHE_NAME).map((n) => caches.delete(n))
        );
    }

    /** Cache primeiro; se houver cache, atualiza em segundo plano. */
    async function staleWhileRevalidate(event, exigirMarca) {
        const cache = await caches.open(CACHE_NAME);
        const cacheado = await cache.match(event.request, { ignoreSearch: event.request.mode === 'navigate' });
        const rede = fetch(event.request)
            .then((response) => {
                if (podeGuardar(response, exigirMarca)) cache.put(event.request, response.clone());
                // Página que sumiu ou passou a exigir permissão: limpa a cópia antiga do aparelho.
                else if (exigirMarca && [401, 403, 404].includes(response.status)) cache.delete(event.request, { ignoreSearch: true });
                return response;
            })
            .catch(() => undefined);

        if (cacheado) {
            event.waitUntil(rede.then(descartar));
            return cacheado;
        }
        const response = await rede;
        if (response) return response;
        if (event.request.mode === 'navigate') return paginaOffline();
        return Response.error();
    }

    /**
     * Rede primeiro, com tempo-limite; sem resposta a tempo, a cópia guardada.
     * A resposta que chegar depois do tempo ainda atualiza (ou apaga) a cópia.
     */
    async function redePrimeiro(event) {
        const cache = await caches.open(CACHE_NAME);
        const rede = fetch(event.request)
            .then((response) => {
                if (podeGuardar(response, true)) cache.put(event.request, response.clone());
                else if ([401, 403, 404].includes(response.status)) cache.delete(event.request, { ignoreSearch: true });
                return response;
            })
            .catch(() => undefined);
        let timer;
        const tempo = new Promise((resolve) => { timer = setTimeout(() => resolve(undefined), TEMPO_REDE_RESTRITA_MS); });
        const response = await Promise.race([rede, tempo]);
        clearTimeout(timer);
        if (response) return response;
        const cacheado = await cache.match(event.request, { ignoreSearch: true });
        if (cacheado) {
            event.waitUntil(rede.then(descartar));
            return cacheado;
        }
        return (await rede) || paginaOffline(await semAcesso(event.request));
    }

    /** Apaga as páginas com permissão guardadas (troca de usuário no aparelho). */
    async function limparRestritas() {
        const cache = await caches.open(CACHE_NAME);
        const pedidos = (await cache.keys())
            .filter((pedido) => caminhosRestritos.has(new URL(pedido.url).pathname));
        pedidos.push(new Request(CHAVE_INDICE));
        await Promise.all(pedidos.map((pedido) => cache.delete(pedido)));
    }

    async function cachePrimeiro(event) {
        const cache = await caches.open(CACHE_NAME);
        const cacheado = await cache.match(event.request);
        if (cacheado) return cacheado;
        const response = await fetch(event.request);
        if (podeGuardar(response, false)) cache.put(event.request, response.clone());
        return response;
    }

    function paginaOffline(semAcessoAqui = false) {
        const texto = semAcessoAqui
            ? 'Você não tem acesso a esta página.<br>Se isso mudou, abra-a de novo com internet.'
            : 'Esta página ainda não foi salva para uso offline.<br>'
                + 'Ela ficará disponível depois de aberta uma vez com internet.';
        const html = '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">'
            + '<meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Sem conexão</title></head>'
            + '<body style="font-family:system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;'
            + 'justify-content:center;margin:0;background:#f9fafb;color:#1f2937;text-align:center;padding:1rem">'
            + '<div><h1 style="font-size:1.25rem">Sem conexão</h1>'
            + '<p style="color:#6b7280">' + texto + '</p>'
            + '<button onclick="location.reload()" style="padding:.5rem 1rem;border-radius:8px;border:1px solid #d1d5db;'
            + 'background:#fff;cursor:pointer">Tentar novamente</button></div></body></html>';
        return new Response(html, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }

    /** Decide se a requisição é do componente e, se for, responde. */
    function tratarFetch(event) {
        const request = event.request;
        const url = new URL(request.url);
        if (url.origin !== self.location.origin) return false;
        const caminho = url.pathname;

        if (comecaCom(caminho, PREFIXOS_SO_REDE)) {
            event.respondWith(fetch(request));
            return true;
        }
        if (request.method !== 'GET') return false;

        if (request.mode === 'navigate' && caminhosPaginas.has(caminho)) {
            event.respondWith(staleWhileRevalidate(event, true));
            return true;
        }
        if (request.mode === 'navigate' && caminhosRestritos.has(caminho)) {
            event.respondWith(redePrimeiro(event));
            return true;
        }
        if (comecaCom(caminho, PREFIXOS_CACHE_PRIMEIRO)) {
            event.respondWith(cachePrimeiro(event));
            return true;
        }
        if (comecaCom(caminho, PREFIXOS_REVALIDAR)) {
            event.respondWith(staleWhileRevalidate(event, false));
            return true;
        }
        return false;
    }

    // ── Listeners (registrados antes dos da app hospedeira) ──

    // O install espera o pré-cache só até este limite: SW que nunca termina de
    // instalar nunca assume o app (e sem ele não há offline nenhum). O que
    // faltar é pedido de novo pela casca (PAGINAS_PCI_PRECACHE).
    const LIMITE_INSTALL_MS = 30000;

    self.addEventListener('install', (event) => {
        const limite = new Promise((resolve) => setTimeout(resolve, LIMITE_INSTALL_MS));
        event.waitUntil(Promise.race([
            preCachear().catch((e) => console.warn('[paginas_pci] pré-cache incompleto:', e)),
            limite,
        ]));
        if (AUTONOMO) self.skipWaiting();
    });

    self.addEventListener('activate', (event) => {
        event.waitUntil(
            limparVersoesAntigas()
                .catch(() => {})
                .then(() => (AUTONOMO ? self.clients.claim() : undefined))
        );
    });

    self.addEventListener('fetch', (event) => {
        if (tratarFetch(event)) event.stopImmediatePropagation();
    });

    // A página pode pedir o pré-cache de novo (ex.: após login ou mudança no admin):
    //   navigator.serviceWorker.controller?.postMessage({ type: 'PAGINAS_PCI_PRECACHE' })
    // Quando o usuário do aparelho muda, a casca pede antes que as páginas com
    // permissão sejam apagadas ('PAGINAS_PCI_LIMPAR_RESTRITAS'); o pré-cache
    // seguinte guarda só as que o novo usuário pode abrir.
    self.addEventListener('message', (event) => {
        const tipo = event.data && event.data.type;
        if (tipo === 'PAGINAS_PCI_PRECACHE') {
            event.waitUntil(preCachear().catch(() => {}));
        } else if (tipo === 'PAGINAS_PCI_LIMPAR_RESTRITAS') {
            event.waitUntil(limparRestritas().then(() => (event.data.precache ? preCachear() : undefined)).catch(() => {}));
        }
    });

{% if codigo_fila %}
    // Quem está logado agora (cookie pci_dono, via Cookie Store, que existe
    // nos mesmos navegadores do Background Sync). Sem ele, vale o dono que a
    // página registrou na fila. Envio de outro usuário não sai com esta sessão.
    async function donoDoCookie() {
        try {
            if (!self.cookieStore) return undefined;
            const cookie = await self.cookieStore.get('pci_dono');
            return cookie && cookie.value ? decodeURIComponent(cookie.value) : undefined;
        } catch (e) {
            return undefined;
        }
    }

    // Background Sync (só Chromium): envia os formulários da fila offline
    // mesmo com a página fechada. Rejeitar faz o navegador tentar de novo
    // mais tarde; erros que dependem do usuário não contam como pendentes.
    self.addEventListener('sync', (event) => {
        if (event.tag !== 'paginas-pci-fila') return;
        event.waitUntil(
            donoDoCookie().then((dono) => self.PaginasPCIFila.esvaziar({ ignorarEspera: true, dono })).then((r) => {
                if (r.pendentes > 0) throw new Error('paginas_pci: envios ainda pendentes');
            })
        );
    });
{% else %}
    console.warn('[paginas_pci] fila offline sem build (dist-sw/fila-sw.js): o SW não enviará formulários pendentes.');
{% endif %}

    self.PaginasPCI = { versao: VERSAO, ehCacheDoComponente, preCachear, limparRestritas };
})();
