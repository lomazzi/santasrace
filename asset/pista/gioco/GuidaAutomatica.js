/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * GuidaAutomatica.js v1.1 - pilota automatico dell'avversario: traiettoria con corda interna, velocita' pianificata sulle curve
 * e sulle frenate, sorpasso del giocatore, uscita dagli incastri e rientro in pista; sfrutta il turbo e va a prendere i pacchi regalo
 */

class GuidaAutomatica {

    static get LIVELLI() {
        // ritmo, aderenza laterale sfruttata (m/s2), frenata pianificata (m/s2), prontezza e imprecisione
        return {
            facile: { nome: 'Facile', ritmo: 0.8, aLaterale: 5.2, aFrenata: 4.2, reazione: 0.55, imprecisione: 0.12 },
            medio: { nome: 'Medio', ritmo: 0.9, aLaterale: 6.6, aFrenata: 5.4, reazione: 0.35, imprecisione: 0.06 },
            difficile: { nome: 'Difficile', ritmo: 1.0, aLaterale: 8.2, aFrenata: 6.6, reazione: 0.2, imprecisione: 0.0 }
        };
    }

    constructor(pista, guida, concorrente, opzioni = {}) {
        // profili di velocita' e di traiettoria calcolati una volta sulla linea centrale
        this.pista = pista;
        this.guida = guida;
        this.concorrente = concorrente;
        this.o = Object.assign({
            livello: 'medio', velocitaMassima: 62, cordaMassima: 1.2, guadagnoSterzo: 2.4, anticipoBase: 8, anticipoVelocita: 0.44, tagliaCurva: 1.6, anticipoCurva: 0.25, rivali: [], dopoArrivo: 0.55
        }, opzioni);
        this.attivo = false;
        this.arrivato = false;
        this._attesaPartenza = 0;
        this._fermo = 0;
        this._retro = 0;
        this._tentativi = 0;
        this._fuori = 0;
        this._contromano = 0;
        this._scarto = 0;
        this._ondeggio = Math.random() * 6.28;
        this._indice = undefined;
        this.richiamo = null;
        this.impostaLivello(this.o.livello);
    }

    impostaLivello(chiave) {
        // cambio di livello: ricalcolo dei profili
        this.livello = GuidaAutomatica.LIVELLI[chiave] ? chiave : 'medio';
        this.p = GuidaAutomatica.LIVELLI[this.livello];
        this._profili();
    }

    _profili() {
        // curvatura con segno, corda verso l'interno, limite di velocita' in curva e frenate all'indietro
        const L = this.pista.linea, n = L.length, passo = this.pista.passo;
        const rotta = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            const a = L[i], b = L[(i + 1) % n];
            rotta[i] = Math.atan2(b.x - a.x, b.z - a.z);
        }
        const giro = x => { while (x > Math.PI) x -= 2 * Math.PI; while (x < -Math.PI) x += 2 * Math.PI; return x; };
        const curva = new Float32Array(n);
        for (let i = 0; i < n; i++) curva[i] = giro(rotta[(i + 2) % n] - rotta[(i - 2 + n) % n]) / (4 * passo);
        const media = (src, r) => {
            const out = new Float32Array(n);
            for (let i = 0; i < n; i++) {
                let s = 0;
                for (let k = -r; k <= r; k++) s += src[(i + k + n) % n];
                out[i] = s / (2 * r + 1);
            }
            return out;
        };
        const liscia = media(curva, 2);
        const larga = media(media(curva, Math.max(3, Math.round(14 / passo))), Math.max(3, Math.round(10 / passo)));
        this.destra = L.map((p, i) => new BABYLON.Vector3(Math.cos(rotta[i]), 0, -Math.sin(rotta[i])));
        this.tangente = L.map((p, i) => new BABYLON.Vector3(Math.sin(rotta[i]), 0, Math.cos(rotta[i])));
        this.curvatura = liscia;
        this.corda = new Float32Array(n);
        for (let i = 0; i < n; i++) this.corda[i] = Math.max(-this.o.cordaMassima, Math.min(this.o.cordaMassima, larga[i] * 90));
        const go = (this.guida && this.guida.o) || {};
        this.sterzoUtile = go.derapata ? go.derapata.sterzoMinimo * 0.92 : 0.9;
        const imbardataUtile = this.sterzoUtile * (go.sterzataMassima || 1.6) * (1 - (go.riduzioneSterzo || 0.3) * 0.6);
        const pianifica = limite => {
            // limite in curva, poi frenate pianificate all'indietro
            const v = new Float32Array(n);
            for (let i = 0; i < n; i++) {
                const k = Math.max(Math.abs(liscia[i]) * 0.8, 1e-4);
                v[i] = Math.min(limite, Math.sqrt(this.p.aLaterale / k), imbardataUtile * 1.3 / k);
            }
            for (let giri = 0; giri < 2; giri++) {
                for (let k = n - 1; k >= 0; k--) {
                    const i = k, j = (k + 1) % n;
                    v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * this.p.aFrenata * passo));
                }
            }
            return v;
        };
        this.velocitaPista = pianifica(this.o.velocitaMassima);
        this.velocitaTurbo = pianifica(84);
    }

    partenza() {
        // al via: piccolo ritardo di reazione
        this.attivo = true;
        this._attesaPartenza = this.p.reazione * (0.6 + Math.random() * 0.8);
    }

    ferma() {
        // fuori gara: comandi a zero
        this.attivo = false;
        this.guida.impostaComandi(0, 0, 0);
    }

    _rientro(pr) {
        // riporta la vettura sulla linea, nel verso di marcia, un poco piu' avanti
        const n = this.pista.linea.length, i = (pr.indice + 2) % n;
        const p = this.pista.linea[i], q = this.pista.linea[(i + 1) % n];
        this.guida.riposiziona(p, Math.atan2(q.x - p.x, q.z - p.z));
        this._fermo = 0; this._retro = 0; this._fuori = 0; this._contromano = 0; this._tentativi = 0;
    }

    aggiorna(dt) {
        // un passo di pilotaggio: va chiamato a ogni frame quando la gara e' in corso
        const g = this.guida, V = BABYLON.Vector3;
        const pos = g.corpo.getAbsolutePosition();
        const pr = this.concorrente.aggiorna(pos, dt);
        if (!this.attivo) { g.impostaComandi(0, 0, 0); return; }
        if (this._attesaPartenza > 0) { this._attesaPartenza -= dt; g.impostaComandi(0, 0, 0); return; }
        const L = this.pista.linea, n = L.length, passo = this.pista.passo;
        const q = g.corpo.rotationQuaternion;
        const avanti = V.Forward().applyRotationQuaternion(q), destraAuto = V.Right().applyRotationQuaternion(q);
        const v = g.velocitaAvanti;
        if (pos.y < -25) { this._rientro(pr); return; }
        this._fuori = Math.abs(pr.laterale) > 7.5 ? this._fuori + dt : 0;
        this._contromano = V.Dot(avanti, pr.direzione) < -0.2 ? this._contromano + dt : 0;
        if (this._fuori > 1.5 || this._contromano > 2.5) { this._rientro(pr); return; }
        if (this._retro > 0) {
            this._retro -= dt;
            const lato = Math.sign(-pr.laterale) || 1;
            g.impostaComandi(0, 1, lato);
            return;
        }
        this._fermo = Math.abs(v) < 1.5 ? this._fermo + dt : 0;
        if (this._fermo > 2.2) {
            this._fermo = 0;
            this._tentativi++;
            if (this._tentativi > 2) { this._rientro(pr); return; }
            this._retro = 1.3;
            return;
        }
        if (Math.abs(v) > 6) this._tentativi = 0;
        const i = pr.indice;
        let scartoVoluto = 0;
        const mio = this.concorrente.distanzaTotale, giro = this.pista.lunghezza;
        for (const r of this.o.rivali) {
            if (!r || r.distanzaTotale === undefined) continue;
            let davanti = ((r.distanzaTotale - mio) % giro + giro) % giro;
            if (davanti > giro / 2) davanti -= giro;
            const latR = -(r.laterale || 0), latMio = -pr.laterale;
            if (davanti > 2 && davanti < 12 + Math.max(0, v) * 0.9 && Math.abs(latR - latMio) < 2.8) scartoVoluto = latR > 0 ? latR - 3.4 : latR + 3.4;
            else if (Math.abs(davanti) <= 2 && Math.abs(latR - latMio) < 2.2) scartoVoluto = latMio > latR ? 1.6 : -1.6;
        }
        scartoVoluto = Math.max(-3.4, Math.min(3.4, scartoVoluto));
        this._scarto += (scartoVoluto - this._scarto) * (1 - Math.exp(-dt * 2.5));
        this._ondeggio += dt * 0.7;
        const errore = this.p.imprecisione * Math.sin(this._ondeggio) * 2;
        const vp = Math.max(0, v);
        let ld = this.o.anticipoBase + vp * this.o.anticipoVelocita;
        let kMax = 1e-4;
        for (let k = 0, m = Math.min(40, Math.round(ld / passo)); k <= m; k++) kMax = Math.max(kMax, Math.abs(this.curvatura[(i + k) % n]));
        ld = Math.max(this.o.anticipoBase, Math.min(ld, Math.sqrt(8 * this.o.tagliaCurva / kMax)));
        const it = (i + Math.max(2, Math.round(ld / passo))) % n;
        const evita = Math.abs(scartoVoluto) > 0.1;
        let laterale = evita ? this._scarto : this.corda[it] + this._scarto;
        if (this.richiamo && !evita) {
            // pacco regalo davanti: la traiettoria si sposta sul pacco
            const r = this.richiamo, davanti = (((r.indice - i) % n) + n) % n * passo;
            if (davanti > 2 && davanti < ld + 35) laterale = V.Dot(r.posizione.subtract(L[r.indice]), this.destra[r.indice]);
        }
        const voluto = Math.max(-3.0, Math.min(3.0, laterale + errore));
        const bersaglio = L[it].add(this.destra[it].scale(voluto));
        const d = bersaglio.subtract(pos);
        const alfa = Math.atan2(V.Dot(d, destraAuto), V.Dot(d, avanti));
        const sterzo = Math.max(-1, Math.min(1, alfa * this.o.guadagnoSterzo));
        const tv = (i + Math.round(Math.max(0, v) * 0.28 / passo)) % n;
        const profilo = g.potenziamento && g.potenziamento.tipo === 'turbo' ? this.velocitaTurbo : this.velocitaPista;
        let obiettivo = Math.min(profilo[tv], profilo[(tv + 3) % n]) * (profilo === this.velocitaTurbo ? 1 : this.p.ritmo);
        if (this.arrivato) obiettivo *= this.o.dopoArrivo;
        let gas = 0, freno = 0;
        if (v > obiettivo + 1.2) freno = Math.min(1, (v - obiettivo) / 5);
        else gas = Math.max(0.35, Math.min(1, (obiettivo - v) / 2.5 + 0.35));
        if (Math.abs(g.angoloDeriva || 0) > 0.45) gas = Math.min(gas, 0.45);
        if (!g.aTerra) { freno = 0; gas = Math.min(gas, 0.6); }
        g.impostaComandi(gas, freno, sterzo);
    }

    distruggi() {
        // nessuna risorsa da liberare oltre allo stato
        this.attivo = false;
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = GuidaAutomatica;
if (typeof window !== 'undefined') window.GuidaAutomatica = GuidaAutomatica;
