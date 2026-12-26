/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * PistaSantasRace.js v1.3 - caricamento delle piste, collisioni Havok (trampolini e rettilinei lunghi come solidi convessi), dati di gara, giri e classifica
 */

class PistaSantasRace {

    static async carica(scena, cartella, fileGlb, fileJson, opzioni = {}) {
        // glb visivo + json dei dati di gara; la fisica Havok deve essere gia' attiva sulla scena
        const [esito, risposta] = await Promise.all([
            BABYLON.SceneLoader.ImportMeshAsync('', cartella, fileGlb, scena),
            fetch(cartella + fileJson)
        ]);
        if (!risposta.ok) throw new Error('[PistaSantasRace] json non trovato: ' + fileJson);
        const dati = await risposta.json();
        return new PistaSantasRace(scena, esito, dati, opzioni);
    }

    constructor(scena, esito, dati, opzioni) {
        // collisori statici, lucine, indice spaziale della linea centrale
        this.scena = scena;
        this.dati = dati;
        this.opzioni = Object.assign({ bagliore: true, intensitaLucine: 1.0, attritoFondo: 0.02, attritoSponde: 0.0, mostraCollisioni: false }, opzioni);
        this.radice = esito.meshes[0];
        this.mesh = esito.meshes.filter(m => m.getTotalVertices && m.getTotalVertices() > 0);
        this.corpiFisici = [];
        const collisioni = this.mesh.filter(m => /^Collisione/.test(m.name) || /^Collisione/.test(m.parent && m.parent.name));
        this.radice.computeWorldMatrix(true);
        for (const m of collisioni) {
            const statica = this._cotta(m);
            m.isVisible = false;
            statica.isVisible = this.opzioni.mostraCollisioni;
            const terreno = /Terreno/.test(m.name);
            const forma = /Trampolino|Rettilineo/.test(m.name) ? new BABYLON.PhysicsShapeConvexHull(statica, scena) : new BABYLON.PhysicsShapeMesh(statica, scena);
            forma.material = { friction: terreno ? 0.3 : this.opzioni.attritoFondo, restitution: 0.05 };
            forma.filterMembershipMask = terreno ? PistaSantasRace.STRATO_TERRENO : PistaSantasRace.STRATO_PISTA;
            statica.isPickable = false;
            statica.freezeWorldMatrix();
            const corpo = new BABYLON.PhysicsBody(statica, BABYLON.PhysicsMotionType.STATIC, false, scena);
            corpo.shape = forma;
            this.corpiFisici.push(corpo);
        }
        this.lucine = this.mesh.filter(m => /Lucine_Pista|Luce_/.test(m.name) && m.material);
        this.statiche = this.mesh.filter(m => !/^Collisione/.test(m.name));
        this.statiche.forEach(m => { m.receiveShadows = true; m.isPickable = false; });
        [this.radice, ...this.radice.getDescendants(false)].forEach(n => { if (n.computeWorldMatrix) { n.computeWorldMatrix(true); n.freezeWorldMatrix(); } });
        this.statiche.forEach(m => { m.doNotSyncBoundingInfo = true; });
        this.congela(true);
        if (this.opzioni.bagliore) {
            let strato = scena.effectLayers && scena.effectLayers.find(s => s.name === 'BaglioreNoel');
            if (!strato) {
                strato = new BABYLON.GlowLayer('BaglioreNoel', scena, { mainTextureSamples: 2, blurKernelSize: 32 });
                strato.intensity = 0.75;
            }
            this.lucine.forEach(m => strato.addIncludedOnlyMesh(m));
        }
        const V = BABYLON.Vector3;
        this.linea = dati.linea.map(p => new V(p[0], p[1], p[2]));
        this.passo = dati.passoLinea;
        this.lunghezza = dati.lunghezza;
        this.checkpoint = dati.checkpoint;
        this.traguardo = dati.traguardo;
        this._tempo = 0;
        this._osservatore = scena.onBeforeRenderObservable.add(() => {
            this._tempo += scena.getEngine().getDeltaTime() / 1000;
            const t = this._tempo;
            this.lucine.forEach((m, k) => {
                m.material.emissiveIntensity = this.opzioni.intensitaLucine * (/Lucine_Pista/.test(m.name)
                    ? 0.85 + 0.15 * Math.sin(t * 3.1) : 0.4 + 0.6 * Math.max(0, Math.sin(t * 4 + k * 1.6)));
            });
        });
    }

    static get STRATO_PISTA() { return 1; }

    static get STRATO_TERRENO() { return 2; }

    quotaTerreno(x, z) {
        // quota del terreno (solo collisore del terreno) in un punto del piano
        const pe = this.scena.getPhysicsEngine();
        if (!pe) return null;
        const esito = this._esitoRaggio || (this._esitoRaggio = new BABYLON.PhysicsRaycastResult());
        pe.raycastToRef(new BABYLON.Vector3(x, 400, z), new BABYLON.Vector3(x, -60, z), esito, { collideWith: PistaSantasRace.STRATO_TERRENO });
        return esito.hasHit ? esito.hitPointWorld.y : null;
    }

    visibile(da, a) {
        // vero se il terreno non si frappone tra due punti (montagna, rilevati, trincee)
        const pe = this.scena.getPhysicsEngine();
        if (!pe) return true;
        const esito = this._esitoRaggio || (this._esitoRaggio = new BABYLON.PhysicsRaycastResult());
        pe.raycastToRef(da, a, esito, { collideWith: PistaSantasRace.STRATO_TERRENO });
        return !esito.hasHit;
    }

    congela(attivo) {
        // materiali statici congelati (le luci restano libere perche' la loro intensita' cambia)
        this.statiche.forEach(m => {
            const mat = m.material;
            if (!mat || this.lucine.includes(m)) return;
            if (attivo) mat.freeze(); else mat.unfreeze();
        });
    }

    _cotta(m) {
        // copia con la trasformazione mondo applicata ai vertici (niente scale negative per Havok)
        m.computeWorldMatrix(true);
        const W = m.getWorldMatrix();
        const pos = m.getVerticesData(BABYLON.VertexBuffer.PositionKind);
        const ind = Array.from(m.getIndices());
        const out = new Float32Array(pos.length);
        const v = new BABYLON.Vector3();
        for (let i = 0; i < pos.length; i += 3) {
            BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(pos[i], pos[i + 1], pos[i + 2], W, v);
            out[i] = v.x; out[i + 1] = v.y; out[i + 2] = v.z;
        }
        if (W.determinant() < 0) {
            for (let i = 0; i < ind.length; i += 3) { const t = ind[i + 1]; ind[i + 1] = ind[i + 2]; ind[i + 2] = t; }
        }
        const statica = new BABYLON.Mesh(m.name + '_Havok', this.scena);
        const vd = new BABYLON.VertexData();
        vd.positions = out; vd.indices = ind;
        vd.applyToMesh(statica);
        return statica;
    }

    posizioneGriglia(posto) {
        // posizione e rotazione Y di un posto di partenza (1..6)
        const g = this.dati.griglia[Math.max(0, Math.min(this.dati.griglia.length - 1, posto - 1))];
        return { posizione: BABYLON.Vector3.FromArray(g.posizione), rotazioneY: g.rotazioneY };
    }

    progresso(posizione, suggerimento) {
        // proiezione sulla linea centrale: s (m), distanza laterale e indice del segmento
        const n = this.linea.length;
        let migliore = 0, dmin = Infinity;
        const prova = i => {
            const p = this.linea[(i + n) % n];
            const dx = p.x - posizione.x, dz = p.z - posizione.z, dy = (p.y - posizione.y) * 0.5;
            const d = dx * dx + dz * dz + dy * dy;
            if (d < dmin) { dmin = d; migliore = (i + n) % n; }
        };
        if (suggerimento === undefined) { for (let i = 0; i < n; i++) prova(i); }
        else { for (let k = -25; k <= 25; k++) prova(suggerimento + k); }
        const a = this.linea[migliore], b = this.linea[(migliore + 1) % n];
        const ab = b.subtract(a); const ap = posizione.subtract(a);
        const t = Math.max(0, Math.min(1, BABYLON.Vector3.Dot(ap, ab) / ab.lengthSquared()));
        const s = (migliore + t) * this.passo;
        const laterale = (ab.x * ap.z - ab.z * ap.x) / Math.max(1e-6, Math.hypot(ab.x, ab.z));
        return { s: s % this.lunghezza, indice: migliore, laterale, direzione: ab.normalize() };
    }

    creaConcorrente(nome) {
        // stato di gara di un veicolo: giri, checkpoint, tempi, contromano
        return new ConcorrenteGara(this, nome);
    }

    distruggi() {
        // rimozione di mesh e corpi fisici
        this.scena.onBeforeRenderObservable.remove(this._osservatore);
        this.corpiFisici.forEach(c => { c.shape && c.shape.dispose(); c.transformNode.dispose(); c.dispose(); });
        this.radice.dispose(false, true);
    }
}

class ConcorrenteGara {

    constructor(pista, nome) {
        // contatori del giro
        this.pista = pista;
        this.nome = nome;
        this.giro = 0;
        this.prossimo = 1;
        this.tempoGiro = 0;
        this.migliore = null;
        this.ultimo = null;
        this.tempi = [];
        this.distanzaTotale = 0;
        this.contromano = false;
        this._indice = undefined;
        this._sPrima = null;
        this.inCorsa = false;
    }

    avvia() {
        // partenza: il primo passaggio sul traguardo apre il giro 1
        this.inCorsa = true;
        this.giro = 1;
        this.tempoGiro = 0;
        this.prossimo = 1;
    }

    aggiorna(posizione, dt) {
        // da chiamare a ogni frame con la posizione del veicolo
        const pr = this.pista.progresso(posizione, this._indice);
        this._indice = pr.indice;
        const L = this.pista.lunghezza;
        const rel = ((pr.s - this.pista.traguardo.s) % L + L) % L;
        if (this._sPrima !== null) {
            let ds = rel - this._sPrima;
            if (ds < -L / 2) ds += L;
            if (ds > L / 2) ds -= L;
            this.distanzaTotale += ds;
            this.contromano = ds < -0.02 && Math.abs(ds) < 5;
            const cps = this.pista.checkpoint;
            if (this.inCorsa) {
                const cp = cps[this.prossimo % cps.length];
                const relCp = ((cp.s - this.pista.traguardo.s) % L + L) % L;
                const attraversato = this.prossimo % cps.length === 0
                    ? (this._sPrima > L - 30 && rel < 30)
                    : (this._sPrima < relCp && rel >= relCp && rel - relCp < 20);
                if (attraversato) {
                    if (this.prossimo % cps.length === 0) {
                        this.ultimo = this.tempoGiro;
                        this.tempi.push(this.tempoGiro);
                        if (this.migliore === null || this.tempoGiro < this.migliore) this.migliore = this.tempoGiro;
                        this.giro++;
                        this.tempoGiro = 0;
                        this.prossimo = 1;
                    } else {
                        this.prossimo++;
                    }
                }
            }
        }
        this._sPrima = rel;
        if (this.inCorsa) this.tempoGiro += dt;
        this.progressoGiro = rel / L;
        this.laterale = pr.laterale;
        return pr;
    }

    punteggio() {
        // valore per la classifica: giri completati e distanza percorsa
        return (this.giro - 1) * this.pista.lunghezza + (this.progressoGiro || 0) * this.pista.lunghezza;
    }

    static formatta(secondi) {
        // m:ss.cc per il cruscotto
        if (secondi === null || secondi === undefined) return '--:--.--';
        const m = Math.floor(secondi / 60), s = secondi - m * 60;
        return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { PistaSantasRace, ConcorrenteGara };
if (typeof window !== 'undefined') { window.PistaSantasRace = PistaSantasRace; window.ConcorrenteGara = ConcorrenteGara; }
