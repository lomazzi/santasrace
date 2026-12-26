/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * ReteGara.js v1.0 - collegamento WebSocket al server delle gare uno contro uno (riconnessione, battito, messaggi JSON)
 * e StatoRemoto: campioni di guida dell'altro giocatore ridisegnati con un piccolo ritardo d'interpolazione
 */

class ReteGara {

    constructor(opzioni = {}) {
        // indirizzo del server e funzioni chiamate all'arrivo dei messaggi e al cambio di stato della linea
        this.o = Object.assign({ indirizzo: '', alMessaggio: () => { }, allaLinea: () => { }, battito: 20000 }, opzioni);
        this.ws = null;
        this.collegato = false;
        this.attesa = 2000;
        this._fermo = false;
        this._timer = null;
        this._battito = null;
    }

    static indirizzoPredefinito() {
        // stessa origine della pagina, cartella del gioco + /ws; in locale si puo' indicare ?rete=ws://...
        const parametro = new URLSearchParams(location.search).get('rete');
        if (parametro && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && /^wss?:\/\//.test(parametro)) return parametro;
        const radice = location.pathname.split('/asset/')[0];
        return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + radice + '/ws';
    }

    connetti() {
        // apertura con riconnessione progressiva fino a 30 secondi
        if (this._fermo || (this.ws && this.ws.readyState <= 1)) return;
        let ws;
        try { ws = new WebSocket(this.o.indirizzo); } catch (e) { this._riprova(); return; }
        this.ws = ws;
        ws.onopen = () => {
            this.collegato = true;
            this.attesa = 2000;
            clearInterval(this._battito);
            this._battito = setInterval(() => this.invia({ t: 'p' }), this.o.battito);
            this.o.allaLinea(true);
        };
        ws.onmessage = e => {
            let m = null;
            try { m = JSON.parse(e.data); } catch (err) { return; }
            if (m && typeof m.t === 'string') this.o.alMessaggio(m);
        };
        ws.onclose = () => {
            const era = this.collegato;
            this.collegato = false;
            clearInterval(this._battito);
            if (this.ws === ws) this.ws = null;
            if (era) this.o.allaLinea(false);
            this._riprova();
        };
        ws.onerror = () => { };
    }

    _riprova() {
        // nuovo tentativo con attesa crescente
        if (this._fermo) return;
        clearTimeout(this._timer);
        this._timer = setTimeout(() => this.connetti(), this.attesa);
        this.attesa = Math.min(30000, this.attesa * 1.8);
    }

    invia(m) {
        // messaggio JSON, scartato se la linea non c'e'
        if (!this.ws || this.ws.readyState !== 1) return false;
        if (this.ws.bufferedAmount > 262144 && m.t === 's') return false;
        this.ws.send(JSON.stringify(m));
        return true;
    }

    chiudi() {
        // chiusura definitiva
        this._fermo = true;
        clearTimeout(this._timer);
        clearInterval(this._battito);
        if (this.ws) try { this.ws.close(); } catch (e) { }
    }
}

class StatoRemoto {

    constructor(ritardo = 110) {
        // campioni ordinati per orologio del mittente; lo scarto tra gli orologi e' stimato dai tempi di arrivo
        this.ritardo = ritardo;
        this.campioni = [];
        this.scarto = null;
        this.ultimoArrivo = 0;
    }

    aggiungi(d, ora) {
        // d[0] = istante di invio in millisecondi sull'orologio dell'altro
        const tS = d[0];
        if (this.campioni.length && tS <= this.campioni[this.campioni.length - 1].t) return;
        const s = ora - tS;
        this.scarto = this.scarto === null ? s : Math.min(s, this.scarto + 0.6);
        this.campioni.push({ t: tS, d });
        if (this.campioni.length > 48) this.campioni.shift();
        this.ultimoArrivo = ora;
    }

    campione(ora) {
        // stato all'istante da mostrare: interpolato tra due campioni, o proiettato in avanti per poco se mancano
        const c = this.campioni;
        if (!c.length) return null;
        const tR = ora - this.scarto - this.ritardo;
        if (c.length === 1 || tR <= c[0].t) return { d: c[0].d, k: 0, b: c[0].d };
        let i = c.length - 2;
        while (i > 0 && c[i].t > tR) i--;
        const A = c[i], B = c[i + 1];
        if (tR <= B.t) return { d: A.d, b: B.d, k: (tR - A.t) / Math.max(1, B.t - A.t) };
        const oltre = Math.min(250, tR - B.t);
        return { d: A.d, b: B.d, k: 1 + oltre / Math.max(1, B.t - A.t) };
    }

    muto(ora) {
        // nessun campione da oltre 3 secondi
        return !this.ultimoArrivo || ora - this.ultimoArrivo > 3000;
    }
}

if (typeof window !== 'undefined') { window.ReteGara = ReteGara; window.StatoRemoto = StatoRemoto; }
