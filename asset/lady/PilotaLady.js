/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * PilotaLady.js v1.5 - pilota "Lady" (bracco pointer), base comune dei piloti intercambiabili
 * zampe sul volante o sul manubrio con cinematica inversa, inclinazioni a molla, orecchie, sciarpa e coda al vento;
 * in moto siede a cavalcioni con le zampe posteriori sulle pedane, si sbilancia nell'impennata, in volo e in piega
 * sale su qualsiasi vettura che esponga Attacco_Pilota e Presa_Volante_SX/DX (in moto anche Pedana_SX/DX)
 */

class PilotaLady {

    static async carica(scena, slitta, cartella, file, opzioni = {}) {
        // carica il glb e lo siede sulla slitta indicata
        const esito = await BABYLON.SceneLoader.ImportMeshAsync('', cartella, file, scena);
        esito.animationGroups.forEach(g => g.stop());
        return new this(scena, slitta, esito.meshes[0], opzioni);
    }

    constructor(scena, slitta, radiceGltf, opzioni) {
        // aggancio al sedile, mappa delle ossa e pose di riposo
        this.scena = scena;
        this.opzioni = Object.assign({
            nomeNodo: 'Lady',
            nome: 'Lady',
            angoloVolante: 0.85,
            inclinazioneCurva: 0.15,
            inclinazioneAccelerazione: 0.022,
            pulsazioneMolla: 8.5,
            smorzamentoMolla: 0.42,
            ventoMassimo: 22,
            compensazioneTesta: 0.55,
            pieghevoleMoto: 0.12,
            chinoMoto: 0.42,
            autoAggiorna: true
        }, opzioni);
        const tutti = [radiceGltf, ...radiceGltf.getDescendants(false)];
        this.nome = this.opzioni.nome;
        this.nodo = tutti.find(n => n.name === this.opzioni.nomeNodo);
        if (!this.nodo) throw new Error('[Pilota] nodo ' + this.opzioni.nomeNodo + ' assente nel glb');
        this.monta(slitta);
        radiceGltf.dispose();
        this.mesh = this.nodo.getChildMeshes(false);
        this.mesh.forEach(m => { m.alwaysSelectAsActiveMesh = true; });

        this.ossa = {};
        for (const n of this.nodo.getDescendants(false)) {
            if (n.getClassName() === 'TransformNode' || n.getClassName() === 'Mesh') {
                if (!this.ossa[n.name] && n !== this.nodo) this.ossa[n.name] = n;
            }
        }
        this.riposo = {};
        const Q = BABYLON.Quaternion;
        for (const nome in this.ossa) {
            const n = this.ossa[nome];
            if (!n.rotationQuaternion) n.rotationQuaternion = Q.FromEulerVector(n.rotation);
            this.riposo[nome] = { q: n.rotationQuaternion.clone(), p: n.position.clone() };
        }
        this._armRiposo = {};
        const armatura = nome => {
            // rotazione di riposo nello spazio armatura (nodo Lady)
            if (this._armRiposo[nome]) return this._armRiposo[nome];
            const n = this.ossa[nome];
            const padre = n.parent && n.parent !== this.nodo ? armatura(n.parent.name) : Q.Identity();
            return (this._armRiposo[nome] = padre.multiply(this.riposo[nome].q));
        };
        Object.keys(this.ossa).forEach(armatura);
        this._assiLocali = {};

        const presenti = nomi => nomi.filter(n => this.ossa[n]);
        this.catene = {
            orecchioDX: presenti(['orecchio_DX_1', 'orecchio_DX_2', 'orecchio_DX_3']),
            orecchioSX: presenti(['orecchio_SX_1', 'orecchio_SX_2', 'orecchio_SX_3']),
            sciarpa: presenti(['sciarpa_1', 'sciarpa_2', 'sciarpa_3', 'sciarpa_4', 'sciarpa_5', 'sciarpa_6']),
            coda: presenti(['coda_1', 'coda_2', 'coda_3', 'coda_4', 'coda_5'])
        };
        if (this.catene.sciarpa.length >= 2) {
            this._dirSciarpa = this.ossa['sciarpa_2'].position.normalizeToNew();
            const giu = new BABYLON.Vector3(0, -1, 0);
            const dirArm = this._dirSciarpa.applyRotationQuaternion(this._armRiposo['sciarpa_1']).normalize();
            this._assePiegaSciarpa = BABYLON.Vector3.Cross(dirArm, giu).normalize();
        }
        this.gambe = null;
        if (['coscia_DX', 'stinco_DX', 'piede_DX', 'coscia_SX', 'stinco_SX', 'piede_SX'].every(n => this.ossa[n])) {
            this.gambe = {};
            for (const lato of ['DX', 'SX']) {
                this.gambe[lato] = { a: this.ossa['stinco_' + lato].position.length(), b: this.ossa['piede_' + lato].position.length() };
            }
        }
        this._chino = 0; this._velChino = 0;
        this._sbilancio = 0; this._velSbilancio = 0;

        this._lunghezze = {};
        for (const lato of ['DX', 'SX']) {
            this._lunghezze[lato] = {
                a: this.ossa['avambraccio_' + lato].position.length(),
                b: this.ossa['zampa_' + lato].position.length()
            };
        }
        this.rollio = 0; this.velRollio = 0;
        this.beccheggio = 0; this.velBeccheggio = 0;
        this._velPrima = 0;
        this._accel = 0;
        this._spintaPrima = 0;
        this._tempo = 0;
        this._casuale = Array.from({ length: 12 }, () => Math.random() * 6.28);
        if (this.opzioni.autoAggiorna) {
            this._osservatore = scena.onBeforeRenderObservable.add(() => {
                const scala = scena.scalaTempo === undefined ? 1 : scena.scalaTempo;
                this.aggiorna(scena.getEngine().getDeltaTime() / 1000 * scala);
            });
        }
    }

    monta(slitta) {
        // sale sulla vettura indicata: sedile, prese del volante e corsa del volante adatta alle zampe
        const attacco = slitta.nodi['Attacco_Pilota'];
        if (!attacco) throw new Error('[Pilota] la vettura non ha Attacco_Pilota');
        if (this.slitta && this.slitta !== slitta && this._angoloOriginale !== undefined) {
            this.slitta.opzioni.angoloVolante = this._angoloOriginale;
        }
        this.slitta = slitta;
        this._angoloOriginale = slitta.opzioni.angoloVolante;
        this.nodo.parent = attacco;
        slitta.opzioni.angoloVolante = this.opzioni.angoloVolante;
        slitta.pilota = this;
        this.prese = { DX: slitta.nodi['Presa_Volante_DX'], SX: slitta.nodi['Presa_Volante_SX'] };
        this.assetto = slitta.assetto === 'moto' ? 'moto' : 'slitta';
        this.pedane = { DX: slitta.nodi['Pedana_DX'], SX: slitta.nodi['Pedana_SX'] };
        this._velPrima = slitta.velocita || 0;
        if (this.gambe && this.assetto !== 'moto') {
            for (const n of ['coscia_DX', 'stinco_DX', 'piede_DX', 'coscia_SX', 'stinco_SX', 'piede_SX']) this.ossa[n].rotationQuaternion.copyFrom(this.riposo[n].q);
        }
    }

    _asseLocale(nome, asseArmatura) {
        // asse dello spazio armatura espresso nel riferimento di riposo dell'osso
        const chiave = nome + asseArmatura.toString();
        if (!this._assiLocali[chiave]) {
            const inv = BABYLON.Quaternion.Inverse(this._armRiposo[nome]);
            this._assiLocali[chiave] = asseArmatura.applyRotationQuaternion(inv).normalize();
        }
        return this._assiLocali[chiave];
    }

    _piega(nome, rotazioni) {
        // rotazione di riposo seguita da piegature attorno ad assi dello spazio armatura
        const Q = BABYLON.Quaternion;
        let q = this.riposo[nome].q.clone();
        for (const [asse, angolo] of rotazioni) {
            if (Math.abs(angolo) < 1e-5) continue;
            q = q.multiply(Q.RotationAxis(this._asseLocale(nome, asse), angolo));
        }
        this.ossa[nome].rotationQuaternion.copyFrom(q);
        return q;
    }

    _molla(valore, velocita, obiettivo, dt) {
        // oscillatore smorzato del secondo ordine
        const w = this.opzioni.pulsazioneMolla, z = this.opzioni.smorzamentoMolla;
        const acc = w * w * (obiettivo - valore) - 2 * z * w * velocita;
        velocita += acc * dt;
        valore += velocita * dt;
        return [valore, velocita];
    }

    _spazioArmatura(nodo) {
        // posizione mondo di un nodo nello spazio del nodo Lady
        const catena = [];
        for (let n = nodo; n; n = n.parent) catena.unshift(n);
        catena.forEach(n => n.computeWorldMatrix(true));
        const inv = this.nodo.computeWorldMatrix(true).clone().invert();
        return BABYLON.Vector3.TransformCoordinates(nodo.getAbsolutePosition(), inv);
    }

    _cinematicaDiretta(nomi) {
        // posizioni e rotazioni in spazio armatura lungo una catena dal bacino
        const Q = BABYLON.Quaternion;
        let rot = Q.Identity(), pos = BABYLON.Vector3.Zero();
        const out = {};
        for (const nome of nomi) {
            const n = this.ossa[nome];
            pos = pos.add(n.position.applyRotationQuaternion(rot));
            rot = rot.multiply(n.rotationQuaternion);
            out[nome] = { pos: pos.clone(), rot: rot.clone() };
        }
        return out;
    }

    _daA(u, v) {
        // quaternione minimo che porta la direzione u su v
        const d = BABYLON.Vector3.Dot(u, v);
        if (d > 0.99999) return BABYLON.Quaternion.Identity();
        const c = BABYLON.Vector3.Cross(u, v);
        return new BABYLON.Quaternion(c.x, c.y, c.z, 1 + d).normalize();
    }

    _zampaSulVolante(lato) {
        // ik a due ossa: spalla-gomito-polso verso la presa sul volante
        const Q = BABYLON.Quaternion, V = BABYLON.Vector3;
        const presa = this.prese[lato];
        if (!presa) return;
        const braccio = 'braccio_' + lato, avamb = 'avambraccio_' + lato, zampa = 'zampa_' + lato;
        this.ossa[braccio].rotationQuaternion.copyFrom(this.riposo[braccio].q);
        this.ossa[avamb].rotationQuaternion.copyFrom(this.riposo[avamb].q);
        const fk = this._cinematicaDiretta(['bacino', 'busto', 'torace', braccio, avamb, zampa]);
        const S = fk[braccio].pos, E = fk[avamb].pos, W = fk[zampa].pos;
        const { a, b } = this._lunghezze[lato];
        let T = this._spazioArmatura(presa);
        const avantiZampa = T.subtract(S).normalize();
        T = T.subtract(avantiZampa.scale(0.035));
        let st = T.subtract(S);
        let d = st.length();
        const dMax = (a + b) * 0.995, dMin = Math.abs(a - b) * 1.05;
        if (d > dMax) { T = S.add(st.scale(dMax / d)); d = dMax; }
        if (d < dMin) { T = S.add(st.scale(dMin / d)); d = dMin; }
        const asse = T.subtract(S).normalize();
        const fuori = lato === 'DX' ? -1 : 1;
        let polo = this.assetto === 'moto' ? new V(0.85 * fuori, -0.55, -0.4) : new V(0.35 * fuori, -1, -0.45);
        polo = polo.subtract(asse.scale(V.Dot(polo, asse))).normalize();
        const lungo = (a * a - b * b + d * d) / (2 * d);
        const alto = Math.sqrt(Math.max(0, a * a - lungo * lungo));
        const E2 = S.add(asse.scale(lungo)).add(polo.scale(alto));
        const d1 = this._daA(E.subtract(S).normalize(), E2.subtract(S).normalize());
        const rotBraccio = d1.multiply(fk[braccio].rot);
        const rotTorace = fk['torace'].rot;
        this.ossa[braccio].rotationQuaternion.copyFrom(Q.Inverse(rotTorace).multiply(rotBraccio));
        const rotAvamb = rotBraccio.multiply(this.riposo[avamb].q);
        const W1 = E2.add(this.ossa[zampa].position.applyRotationQuaternion(rotAvamb));
        const d2 = this._daA(W1.subtract(E2).normalize(), T.subtract(E2).normalize());
        const rotAvamb2 = d2.multiply(rotAvamb);
        this.ossa[avamb].rotationQuaternion.copyFrom(Q.Inverse(rotBraccio).multiply(rotAvamb2));
    }

    _zampaSullaPedana(lato) {
        // ik a due ossa anca-ginocchio-garretto verso un punto sopra e dietro la pedana, poi piede puntato sulla pedana
        const Q = BABYLON.Quaternion, V = BABYLON.Vector3;
        const pedana = this.pedane[lato];
        if (!pedana || !this.gambe) return;
        const coscia = 'coscia_' + lato, stinco = 'stinco_' + lato, piede = 'piede_' + lato;
        for (const n of [coscia, stinco, piede]) this.ossa[n].rotationQuaternion.copyFrom(this.riposo[n].q);
        const fk = this._cinematicaDiretta(['bacino', coscia, stinco, piede]);
        const S = fk[coscia].pos, E = fk[stinco].pos;
        const { a, b } = this.gambe[lato];
        const P = this._spazioArmatura(pedana);
        let T = P.add(new V(0, 0.085, -0.075));
        let st = T.subtract(S);
        let d = st.length();
        const dMax = (a + b) * 0.995, dMin = Math.abs(a - b) * 1.05;
        if (d > dMax) { T = S.add(st.scale(dMax / d)); d = dMax; }
        if (d < dMin) { T = S.add(st.scale(dMin / d)); d = dMin; }
        const asse = T.subtract(S).normalize();
        const fuori = lato === 'DX' ? -1 : 1;
        let polo = new V(0.35 * fuori, 0.15, 1);
        polo = polo.subtract(asse.scale(V.Dot(polo, asse))).normalize();
        const lungo = (a * a - b * b + d * d) / (2 * d);
        const alto = Math.sqrt(Math.max(0, a * a - lungo * lungo));
        const E2 = S.add(asse.scale(lungo)).add(polo.scale(alto));
        const d1 = this._daA(E.subtract(S).normalize(), E2.subtract(S).normalize());
        const rotCoscia = d1.multiply(fk[coscia].rot);
        this.ossa[coscia].rotationQuaternion.copyFrom(Q.Inverse(fk['bacino'].rot).multiply(rotCoscia));
        const rotStinco = rotCoscia.multiply(this.riposo[stinco].q);
        const W1 = E2.add(this.ossa[piede].position.applyRotationQuaternion(rotStinco));
        const d2 = this._daA(W1.subtract(E2).normalize(), T.subtract(E2).normalize());
        const rotStinco2 = d2.multiply(rotStinco);
        this.ossa[stinco].rotationQuaternion.copyFrom(Q.Inverse(rotCoscia).multiply(rotStinco2));
        const rotPiede = rotStinco2.multiply(this.riposo[piede].q);
        const punta = this._puntaPiede || (this._puntaPiede = {});
        if (!punta[lato]) {
            const fk0 = this._cinematicaDiretta(['bacino', coscia, stinco, piede]);
            punta[lato] = { dir: new V(0, 0, 1).applyRotationQuaternion(Q.Inverse(fk0[piede].rot)) };
        }
        const dirOra = punta[lato].dir.applyRotationQuaternion(rotPiede).normalize();
        const dirVoluta = P.add(new V(0, -0.01, 0.05)).subtract(T).normalize();
        const d3 = this._daA(dirOra, dirVoluta);
        this.ossa[piede].rotationQuaternion.copyFrom(Q.Inverse(rotStinco2).multiply(d3.multiply(rotPiede)));
    }

    _codaInSella(t, vento) {
        // in moto la coda scende dietro la sella: ogni segmento orientato all'indietro e in basso, il vento la solleva
        const Q = BABYLON.Quaternion, V = BABYLON.Vector3;
        const nomi = this.catene.coda;
        if (!nomi.length) return;
        nomi.forEach(n => this.ossa[n].rotationQuaternion.copyFrom(this.riposo[n].q));
        let globalePadre = this._cinematicaDiretta(['bacino'])['bacino'].rot;
        nomi.forEach((nome, k) => {
            const osso = this.ossa[nome];
            const globale = globalePadre.multiply(osso.rotationQuaternion);
            const figlio = this.ossa[nomi[k + 1]];
            const locale = figlio ? figlio.position : BABYLON.Vector3.Up();
            const ora = locale.applyRotationQuaternion(globale).normalize();
            const ondeggio = Math.sin(t * (3 + vento * 6) - k * 0.8) * (0.08 + 0.18 * vento) * (k + 1) / nomi.length;
            const voluta = new V(ondeggio, -(1.1 - 0.75 * Math.min(1, vento)) + 0.12 * k, -1).normalize();
            const nuova = this._daA(ora, voluta).multiply(globale);
            osso.rotationQuaternion.copyFrom(Q.Inverse(globalePadre).multiply(nuova));
            globalePadre = nuova;
        });
    }

    aggiorna(dt) {
        // posa completa del personaggio a ogni frame
        dt = Math.min(Math.max(dt, 0), 0.05);
        if (dt <= 0) return;
        this._tempo += dt;
        const t = this._tempo, s = this.slitta, o = this.opzioni, V = BABYLON.Vector3;
        const X = V.Right(), Y = V.Up(), Z = V.Forward();
        const vel = Math.abs(s.velocita);
        const vento = Math.min(1.25, vel / o.ventoMassimo);

        const dv = (s.velocita - this._velPrima) / dt;
        this._velPrima = s.velocita;
        const sp = s.spinta();
        const ds = (sp - this._spintaPrima) / dt;
        this._spintaPrima = sp;
        const stimata = Math.abs(dv) > 0.01 ? dv : ds * 6;
        this._accel += (stimata - this._accel) * (1 - Math.exp(-dt / 0.12));

        const sterzo = s.curva !== undefined ? s.curva : (s._sterzoVisivo !== undefined ? s._sterzoVisivo : s.sterzo);
        const moto = this.assetto === 'moto';
        let rollioObiettivo = sterzo * (moto ? o.pieghevoleMoto : o.inclinazioneCurva) * Math.min(1, 0.3 + vel / 10);
        let beccheggioObiettivo = Math.max(-0.2, Math.min(0.2, -this._accel * o.inclinazioneAccelerazione)) * (moto ? 0.6 : 1);
        let chinoObiettivo = 0, sbilancioObiettivo = 0;
        if (moto) {
            const imp = s.impennata || 0, aria = !!s.inAria, gas = s.acceleratore || 0, freno = s.statoStop ? 1 : 0;
            chinoObiettivo = o.chinoMoto + imp * 0.55 + (aria ? (gas - freno) * 0.22 : 0);
            if (aria) sbilancioObiettivo = (s.sterzo || 0) * 0.22;
            if (s.caduta > 0) { rollioObiettivo += Math.sin(t * 14) * 0.16 * Math.min(1, s.caduta); chinoObiettivo -= 0.25 * Math.min(1, s.caduta); }
        }
        [this.rollio, this.velRollio] = this._molla(this.rollio, this.velRollio, rollioObiettivo, dt);
        [this.beccheggio, this.velBeccheggio] = this._molla(this.beccheggio, this.velBeccheggio, beccheggioObiettivo, dt);
        [this._chino, this._velChino] = this._molla(this._chino, this._velChino, chinoObiettivo, dt);
        [this._sbilancio, this._velSbilancio] = this._molla(this._sbilancio, this._velSbilancio, sbilancioObiettivo, dt);

        const respiro = Math.sin(t * 2.4) * 0.012;
        const ch = this._chino;
        this._piega('bacino', [[Z, this.rollio + this._sbilancio], [X, this.beccheggio + ch * 0.4]]);
        this._piega('busto', [[X, respiro + ch * 0.35]]);
        this._piega('torace', [[X, -respiro * 0.5 + ch * 0.25]]);
        const ansimo = Math.sin(t * 8.5) * 0.012 * (1 - Math.min(1, vento));
        const c = o.compensazioneTesta;
        this._piega('collo', [[Z, -(this.rollio + this._sbilancio) * c * 0.5], [X, -ch * 0.45]]);
        this._piega('testa', [[Z, -(this.rollio + this._sbilancio) * c * 0.5], [X, -this.beccheggio * c + ansimo - ch * 0.5]]);

        this._zampaSulVolante('DX');
        this._zampaSulVolante('SX');
        if (moto) { this._zampaSullaPedana('DX'); this._zampaSullaPedana('SX'); }

        const ripara = Math.max(0, Math.min(1, vento));
        for (const [catena, lato] of [[this.catene.orecchioDX, -1], [this.catene.orecchioSX, 1]]) {
            const freq = 2.2 + 9 * vento;
            catena.forEach((nome, k) => {
                const fase = t * freq * 6.283 - k * 0.9 + (lato > 0 ? 1.7 : 0) + this._casuale[k];
                const turb = Math.sin(fase) + 0.45 * Math.sin(fase * 2.3 + this._casuale[k + 3]);
                const amp = (0.035 + 0.3 * vento) * (0.6 + 0.35 * k);
                const indietro = ripara * [0.42, 0.2, 0.1][k] + turb * amp;
                const fuori = lato * (ripara * [0.8, 0.2, 0.07][k] + Math.max(0, turb) * amp * 0.6)
                    + lato * this.velRollio * 0.08 * (k + 1) - this.rollio * 0.6 * (k === 0 ? 1 : 0.3);
                this._piega(nome, [[X, indietro], [Z, fuori]]);
            });
        }

        const asse = this._assePiegaSciarpa || X;
        const cadutaTot = 2.3 * (1 - Math.min(1, vento * 1.15));
        const freqS = 2.5 + 11 * vento;
        this.catene.sciarpa.forEach((nome, k) => {
            const fase = t * freqS * 6.283 - k * 1.05;
            const caduta = cadutaTot * (k === 0 ? 0.45 : 0.11);
            const onda = Math.sin(fase) * (0.05 + 0.42 * vento) * (0.5 + 0.12 * k);
            const lat = Math.sin(fase * 0.7 + 1.3) * (0.03 + 0.2 * vento) - sterzo * 0.35 * vento * (k === 0 ? 1 : 0.2);
            this._piega(nome, [[asse, caduta + onda], [Y, lat]]);
        });

        const scodinzolo = Math.sin(t * (vento > 0.6 ? 4 : 9)) * (vento > 0.6 ? 0.08 : 0.22);
        if (moto) this._codaInSella(t, vento);
        else this.catene.coda.forEach((nome, k) => {
            this._piega(nome, [[Y, scodinzolo * (0.4 + 0.25 * k)], [X, -0.04 * vento * k]]);
        });
    }

    distruggi() {
        // rimozione dalla scena
        if (this._osservatore) this.scena.onBeforeRenderObservable.remove(this._osservatore);
        if (this._angoloOriginale !== undefined) this.slitta.opzioni.angoloVolante = this._angoloOriginale;
        if (this.slitta.pilota === this) this.slitta.pilota = null;
        this.nodo.dispose(false, true);
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = PilotaLady;
if (typeof window !== 'undefined') window.PilotaLady = PilotaLady;
