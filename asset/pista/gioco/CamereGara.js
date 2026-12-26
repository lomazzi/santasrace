/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * CamereGara.js v1.6 - telecamere: occhi del pilota, a bordo, inseguimento, TV a bordo pista, presentazione, vetrina
 * funziona con qualsiasi vettura e pilota, anche cambiati a caldo
 */

class CamereGara {

    constructor(scena, slitta, pilota, pista, opzioni = {}) {
        // una sola camera universale guidata dal codice, senza input utente
        this.scena = scena;
        this.slitta = slitta;
        this.pilota = pilota;
        this.pista = pista;
        this.o = Object.assign({
            distanzaInseguimento: 4.2,
            altezzaInseguimento: 1.9,
            abbassaMira: 1.3,
            distanzaMira: 5,
            campoVelocita: 0.16,
            morbidezza: 0.07,
            campoOcchi: 1.15,
            campoBordo: 1.05,
            campoInseguimento: 1.0,
            puntoBordo: [0, 1.12, 0.8],
            occhioLady: [0, 1.01, 0.30],
            sfumaScarico: 1,
            testaSlitta: [0, 1.485, 0.04],
            postazioniTV: 14,
            semeTV: 7
        }, opzioni);
        const V = BABYLON.Vector3;
        this.camera = new BABYLON.UniversalCamera('CameraGara', new V(0, 10, -20), scena);
        this.camera.minZ = 0.04;
        this.camera.maxZ = 2500;
        this.camera.inputs.clear();
        scena.activeCamera = this.camera;
        this.modi = ['inseguimento', 'occhi', 'bordo', 'tv'];
        this.tv = null;
        this.modo = 'inseguimento';
        this._presentazione = null;
        this._pos = null;
        this._mira = null;
        this._vetrina = null;
        this.cambiaEquipaggio(slitta, pilota);
        this._osservatore = scena.onBeforeRenderObservable.add(() => this.aggiorna(scena.getEngine().getDeltaTime() / 1000));
    }

    cambiaEquipaggio(slitta, pilota) {
        // aggancio a una nuova vettura e/o a un nuovo pilota
        this.slitta = slitta;
        this.pilota = pilota;
        this._radiceSlitta = slitta.nodi['NoelExpress'] || slitta.nodi['CatsExpress'] || slitta.radice;
        this._occhioTesta = null;
        if (pilota && pilota.ossa['testa']) this._preparaOcchi();
        const motore = slitta.nodi['Motore'];
        this._scarico = motore ? [motore, ...motore.getChildMeshes(true)].filter(m => m.material && /Acciaio|Scarico_Forato/.test(m.material.name)) : [];
        this._scarico.forEach(m => { m.material = m.material.clone(m.material.name + '_Sfumabile'); });
        this._sfumato = false;
    }

    vetrina(attiva, scostamento = 0) {
        // giro lento attorno alla vettura ferma in griglia; lo scostamento la sposta a destra dell'inquadratura
        this._vetrina = attiva ? { angolo: this._vetrina ? this._vetrina.angolo : 2.4, scostamento } : null;
    }

    _aggiornaVetrina(dt) {
        // camera in orbita bassa con la vettura al centro
        const V = BABYLON.Vector3;
        this._vetrina.angolo += dt * 0.32;
        const W = this._forza(this._radiceSlitta);
        const centro = V.TransformCoordinates(new V(0, 0.75, -0.1), W);
        const a = this._vetrina.angolo;
        const locale = new V(Math.sin(a) * 4.2, 1.35 + 0.35 * Math.sin(a * 0.7), Math.cos(a) * 4.2);
        const pos = V.TransformCoordinates(locale.add(new V(0, 0.75, -0.1)), W);
        const destra = V.Cross(V.Up(), centro.subtract(pos)).normalize();
        this.camera.position.copyFrom(pos);
        this.camera.setTarget(centro.subtract(destra.scale(this._vetrina.scostamento)));
        this.camera.fov = 0.72;
    }

    _forza(nodo) {
        // ricalcolo della catena di matrici mondo dal nodo radice
        const catena = [];
        for (let n = nodo; n; n = n.parent) catena.unshift(n);
        catena.forEach(n => n.computeWorldMatrix(true));
        return nodo.getWorldMatrix();
    }

    _preparaOcchi() {
        // punto e direzione dello sguardo espressi nello spazio dell'osso testa (posa di riposo)
        const V = BABYLON.Vector3;
        const W = this._forza(this.pilota.nodo);
        const occhio = V.TransformCoordinates(V.FromArray((this.pilota.opzioni && this.pilota.opzioni.occhio) || this.o.occhioLady), W);
        const avanti = V.TransformNormal(new V(0, 0, 1), W);
        const inv = this._forza(this.pilota.ossa['testa']).clone().invert();
        this._occhioTesta = V.TransformCoordinates(occhio, inv);
        this._avantiTesta = V.TransformNormal(avanti, inv);
    }

    _occhi() {
        // posizione e sguardo correnti del pilota (o del posto di guida se assente)
        const V = BABYLON.Vector3;
        if (this._occhioTesta && this.pilota.nodo.isEnabled()) {
            const W = this._forza(this.pilota.ossa['testa']);
            return { pos: V.TransformCoordinates(this._occhioTesta, W), dir: V.TransformNormal(this._avantiTesta, W).normalize() };
        }
        const W = this._forza(this._radiceSlitta);
        return { pos: V.TransformCoordinates(new V(0, 1.35, -0.2), W), dir: V.TransformNormal(new V(0, 0, 1), W).normalize() };
    }

    _preparaTV() {
        // postazioni a bordo pista: una per settore, lato esterno della curva, la piu' libera dal terreno
        const V = BABYLON.Vector3, pista = this.pista, P = pista.linea, n = P.length, passo = pista.passo, L = pista.lunghezza;
        const N = this.o.postazioniTV;
        let seme = this.o.semeTV;
        const caso = () => { seme = (seme * 16807) % 2147483647; return seme / 2147483647; };
        const punto = s => P[((Math.round(s / passo) % n) + n) % n];
        const tipi = [
            { nome: 'palo', distanza: [9, 16], altezza: [3, 5.5], inquadratura: 11 },
            { nome: 'gru', distanza: [18, 30], altezza: [9, 15], inquadratura: 24 },
            { nome: 'radente', distanza: [3.2, 5.5], altezza: [0.7, 1.4], inquadratura: 7 }
        ];
        const postazioni = [];
        for (let k = 0; k < N; k++) {
            const s0 = k * L / N, s1 = (k + 1) * L / N, sc = (s0 + s1) / 2;
            const p = punto(sc), dir = punto(sc + 4).subtract(punto(sc - 4)).normalize();
            const normale = new V(dir.z, 0, -dir.x).normalize();
            const corda = punto(sc - 30).add(punto(sc + 30)).scale(0.5);
            const esterno = Math.sign(V.Dot(p.subtract(corda), normale)) || (k % 2 ? 1 : -1);
            const campioni = [];
            for (let q = s0 - 10; q <= s1 + 10; q += 8) campioni.push(punto(q).add(new V(0, 1, 0)));
            let migliore = null;
            const ordine = [k % 3, (k + 1) % 3, (k + 2) % 3];
            for (const ti of ordine) {
                for (const lato of [esterno, -esterno]) {
                    const t = tipi[ti];
                    const dist = t.distanza[0] + (t.distanza[1] - t.distanza[0]) * caso();
                    const alt = t.altezza[0] + (t.altezza[1] - t.altezza[0]) * caso();
                    const base = p.add(normale.scale(lato * (6 + dist)));
                    const terra = pista.quotaTerreno(base.x, base.z);
                    const pos = new V(base.x, Math.max(terra === null ? p.y : terra, p.y) + alt, base.z);
                    const visti = campioni.filter(c => pista.visibile(pos, c)).length / campioni.length;
                    const punteggio = visti + (lato === esterno ? 0.08 : 0) + (ti === ordine[0] ? 0.05 : 0);
                    if (!migliore || punteggio > migliore.punteggio) migliore = { punteggio, pos, tipo: t };
                }
                if (migliore.punteggio > 1.05) break;
            }
            postazioni.push({ sInizio: s0, sFine: s1, posizione: migliore.pos, tipo: migliore.tipo.nome, inquadratura: migliore.tipo.inquadratura, visibilita: Math.min(1, migliore.punteggio) });
        }
        const g = pista.dati.galleria;
        if (g) {
            const sUscita = g.sFine, p = punto(sUscita + 24);
            postazioni.push({ sInizio: (g.sInizio + 18) % L, sFine: (sUscita + 6) % L, posizione: p.add(new V(0, 5.8, 0)), tipo: 'imbocco', inquadratura: 9, priorita: true, visibilita: 1 });
        }
        this.tv = { postazioni, attiva: -1, mira: null, fov: 0.6, settore: L / N };
    }

    _dentro(s, a, b) {
        // appartenenza a un intervallo periodico lungo il giro
        return a <= b ? (s >= a && s < b) : (s >= a || s < b);
    }

    _aggiornaTV(dt) {
        // regia: postazione del settore in cui si trova la slitta, brandeggio morbido e zoom per inquadratura costante
        const V = BABYLON.Vector3, c = this.camera;
        if (!this.tv) this._preparaTV();
        const tv = this.tv;
        const Ws = this._forza(this._radiceSlitta);
        const centro = V.TransformCoordinates(new V(0, 0.8, 0), Ws);
        const avanti = V.TransformNormal(new V(0, 0, 1), Ws).normalize();
        const pr = this.pista.progresso(centro);
        let k = tv.postazioni.findIndex(p => p.priorita && this._dentro(pr.s, p.sInizio, p.sFine));
        if (k < 0) k = Math.floor(pr.s / tv.settore) % this.o.postazioniTV;
        const taglio = k !== tv.attiva;
        tv.attiva = k;
        const post = tv.postazioni[k];
        const velocita = this.slitta.velocita || 0;
        const obiettivo = centro.add(avanti.scale(velocita * 0.12));
        tv.mira = taglio || !tv.mira ? obiettivo.clone() : V.Lerp(tv.mira, obiettivo, 1 - Math.exp(-dt / 0.1));
        const distanza = V.Distance(post.posizione, centro);
        const campo = Math.max(0.06, Math.min(1.1, 2 * Math.atan(post.inquadratura / (2 * Math.max(1, distanza)))));
        tv.fov = taglio ? campo : tv.fov + (campo - tv.fov) * (1 - Math.exp(-dt / 0.25));
        this._tempoTV = (this._tempoTV || 0) + dt;
        const tremolio = post.tipo === 'radente' ? 0 : 0.03 * distanza / 20;
        const mira = tv.mira.add(new V(Math.sin(this._tempoTV * 1.7) * tremolio, Math.sin(this._tempoTV * 2.3 + 1) * tremolio, 0));
        c.position.copyFrom(post.posizione);
        c.setTarget(mira);
        c.fov = tv.fov;
    }

    postazioneTV() {
        // postazione attiva (per scritte di regia o debug)
        return this.tv && this.tv.attiva >= 0 ? this.tv.postazioni[this.tv.attiva] : null;
    }

    impostaInseguimento(distanza, altezza) {
        // offset della vista da dietro, misurati dalla testa del pilota (metri)
        if (typeof distanza === 'number') this.o.distanzaInseguimento = Math.max(1, Math.min(14, distanza));
        if (typeof altezza === 'number') this.o.altezzaInseguimento = Math.max(-0.5, Math.min(6, altezza));
        this._pos = null;
    }

    ciclo() {
        // modalita' successiva
        this.modo = this.modi[(this.modi.indexOf(this.modo) + 1) % this.modi.length];
        this._pos = null;
        return this.modo;
    }

    imposta(modo) {
        // modalita' esplicita
        if (this.modi.includes(modo)) { this.modo = modo; this._pos = null; }
    }

    presentazione(chiavi, opzioni = {}) {
        // volo lungo fotogrammi chiave (quelli del json se non indicati); risolve alla fine o con salta()
        // opzioni.sospesa: la camera resta sul primo fotogramma finche' non si chiama avviaPresentazione()
        // opzioni.dolce: velocita' continua tra i fotogrammi, partenza e arrivo rallentati
        const k = chiavi || this.pista.dati.cameraPresentazione;
        return new Promise(risolvi => {
            this._presentazione = { t: 0, durata: k[k.length - 1].t, chiavi: k, risolvi, sospesa: !!opzioni.sospesa, dolce: opzioni.dolce !== undefined ? !!opzioni.dolce : !!chiavi };
        });
    }

    avviaPresentazione() {
        // fa partire un volo preparato come sospeso
        if (this._presentazione) this._presentazione.sospesa = false;
    }

    get tempoPresentazione() {
        // secondi trascorsi nel volo (null se non c'e' volo)
        return this._presentazione ? this._presentazione.t : null;
    }

    salta() {
        // interrompe la presentazione
        if (this._presentazione && !this._presentazione.sospesa) this._presentazione.t = this._presentazione.durata;
    }

    _catmull(p0, p1, p2, p3, t) {
        // interpolazione Catmull-Rom su vettori
        const t2 = t * t, t3 = t2 * t;
        return p1.scale(2).add(p2.subtract(p0).scale(t)).add(p0.scale(2).subtract(p1.scale(5)).add(p2.scale(4)).subtract(p3).scale(t2))
            .add(p1.scale(3).subtract(p0).subtract(p2.scale(3)).add(p3).scale(t3)).scale(0.5);
    }

    aggiorna(dt) {
        // posizionamento della camera a ogni frame
        const V = BABYLON.Vector3, c = this.camera, o = this.o;
        dt = Math.min(Math.max(dt, 0), 0.1);
        if (this._vetrina) { this._aggiornaVetrina(dt); return; }
        if (this._presentazione) {
            const pr = this._presentazione, k = pr.chiavi;
            if (!pr.sospesa) pr.t += dt;
            let t = Math.min(pr.t, pr.durata);
            if (pr.dolce) t = pr.durata * (0.5 - 0.5 * Math.cos(Math.PI * t / pr.durata));
            let i = 0;
            while (i < k.length - 2 && t > k[i + 1].t) i++;
            const u = Math.min(1, Math.max(0, (t - k[i].t) / Math.max(1e-6, k[i + 1].t - k[i].t)));
            const e = pr.dolce ? u : u * u * (3 - 2 * u);
            const P = j => V.FromArray(k[Math.max(0, Math.min(k.length - 1, j))].posizione);
            const M = j => V.FromArray(k[Math.max(0, Math.min(k.length - 1, j))].mira);
            c.position.copyFrom(this._catmull(P(i - 1), P(i), P(i + 1), P(i + 2), e));
            c.setTarget(this._catmull(M(i - 1), M(i), M(i + 1), M(i + 2), e));
            const f0 = k[i].fov || 0.9, f1 = k[Math.min(k.length - 1, i + 1)].fov || 0.9;
            c.fov = f0 + (f1 - f0) * e;
            if (pr.t >= pr.durata) { this._presentazione = null; this._pos = null; pr.risolvi(); }
            return;
        }
        const sfuma = this.modo === 'inseguimento' && this.o.sfumaScarico < 1;
        if (sfuma !== this._sfumato) {
            const blocco = this.scena.blockMaterialDirtyMechanism;
            this.scena.blockMaterialDirtyMechanism = false;
            this._scarico.forEach(m => {
                m.visibility = sfuma ? this.o.sfumaScarico : 1;
                m.material.transparencyMode = sfuma ? BABYLON.Material.MATERIAL_ALPHABLEND : BABYLON.Material.MATERIAL_OPAQUE;
            });
            this.scena.blockMaterialDirtyMechanism = blocco;
            this._sfumato = sfuma;
        }
        const scossa = this._scossaVettore(dt);
        const occhi = this._occhi();
        const Ws = this._forza(this._radiceSlitta);
        const avantiSlitta = V.TransformNormal(new V(0, 0, 1), Ws).normalize();
        let pos, mira;
        if (this.modo === 'occhi') {
            pos = occhi.pos.add(scossa.scale(0.7)); mira = occhi.pos.add(occhi.dir.scale(10)).add(scossa.scale(0.3));
            c.fov = o.campoOcchi;
            c.position.copyFrom(pos); c.setTarget(mira);
            this._pos = null;
            return;
        }
        if (this.modo === 'tv') {
            this._pos = null;
            this._aggiornaTV(dt);
            return;
        }
        if (this.modo === 'bordo') {
            pos = V.TransformCoordinates(V.FromArray(o.puntoBordo), Ws).add(scossa.scale(0.8));
            mira = pos.add(avantiSlitta.scale(10)).subtract(V.Up().scale(0.6)).add(scossa.scale(0.3));
            c.fov = o.campoBordo;
            c.position.copyFrom(pos); c.setTarget(mira);
            this._pos = null;
            return;
        }
        const piatto = new V(avantiSlitta.x, 0, avantiSlitta.z).normalize();
        const testa = V.TransformCoordinates(V.FromArray(o.testaSlitta), Ws);
        pos = testa.subtract(piatto.scale(o.distanzaInseguimento)).add(V.Up().scale(o.altezzaInseguimento));
        mira = testa.add(avantiSlitta.scale(o.distanzaMira)).subtract(V.Up().scale(o.abbassaMira * Math.max(0, Math.min(1.3, o.altezzaInseguimento / 1.9))));
        const scarto = pos.subtract(testa), scartoMira = mira.subtract(testa);
        if (!this._pos) { this._pos = scarto.clone(); this._mira = scartoMira.clone(); }
        const k = 1 - Math.exp(-dt / o.morbidezza);
        this._pos = V.Lerp(this._pos, scarto, k);
        this._mira = V.Lerp(this._mira, scartoMira, k);
        const velocita = this.slitta.velocita ? Math.abs(this.slitta.velocita) : 0;
        c.fov = o.campoInseguimento + o.campoVelocita * Math.min(1, velocita / 42);
        c.position.copyFrom(testa.add(this._pos).add(scossa));
        c.setTarget(testa.add(this._mira).add(scossa.scale(0.35)));
    }

    scossa(intensita) {
        // colpo improvviso (atterraggio, urto): si somma e si smorza in pochi decimi di secondo
        this._impulso = Math.min(1.5, (this._impulso || 0) + Math.max(0, intensita));
    }

    vibrazione(intensita) {
        // tremolio continuo (velocita' sulla neve battuta), 0..1
        this._vibrazione = Math.max(0, Math.min(1, intensita));
    }

    _scossaVettore(dt) {
        // spostamento pseudo-casuale della camera dato da colpi e vibrazione
        const V = BABYLON.Vector3;
        this._tScossa = (this._tScossa || 0) + dt;
        this._impulso = (this._impulso || 0) * Math.exp(-dt / 0.2);
        const a = this._impulso * 0.14 + (this._vibrazione || 0) * 0.018;
        if (a < 1e-4) return V.Zero();
        const t = this._tScossa;
        return new V(Math.sin(t * 37.1) + 0.5 * Math.sin(t * 23.7), Math.sin(t * 41.3 + 1) + 0.6 * Math.sin(t * 19.1), 0.5 * Math.sin(t * 29.9 + 2)).scale(a);
    }

    distruggi() {
        // rimozione
        this.scena.onBeforeRenderObservable.remove(this._osservatore);
        this.camera.dispose();
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = CamereGara;
if (typeof window !== 'undefined') window.CamereGara = CamereGara;
