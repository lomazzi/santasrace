/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * MeteoNatale.js v1.0 - meteo regolabile: quantita' di neve, vento a raffiche, nebbia, nuvolosita'
 */

class MeteoNatale {

    static get PRESET() {
        // combinazioni pronte per il pannello
        return {
            sereno: { neve: 0, vento: 0.08, nebbia: 0.06, nuvole: 0.08 },
            leggera: { neve: 0.3, vento: 0.2, nebbia: 0.15, nuvole: 0.35 },
            nevicata: { neve: 0.65, vento: 0.3, nebbia: 0.3, nuvole: 0.7 },
            bufera: { neve: 1, vento: 0.95, nebbia: 0.55, nuvole: 0.92 },
            nebbia: { neve: 0.06, vento: 0.04, nebbia: 0.9, nuvole: 0.75 }
        };
    }

    static get VOCI() {
        // cursori del pannello
        return [
            { chiave: 'neve', etichetta: 'Neve che cade' },
            { chiave: 'vento', etichetta: 'Vento' },
            { chiave: 'nebbia', etichetta: 'Nebbia' },
            { chiave: 'nuvole', etichetta: 'Nuvolosita\'' }
        ];
    }

    constructor(scena, opzioni = {}) {
        // fiocchi, neve trascinata a terra, cupola di nuvole, osservatore per frame
        this.scena = scena;
        this.o = Object.assign({ paesaggio: null, cielo: null, sole: null, slitta: null, direzioneVento: 0.7, raggioNuvole: 1440, ventoMassimo: 11 }, opzioni);
        this.valori = Object.assign({}, MeteoNatale.PRESET.leggera, opzioni.valori || {});
        this._scala = 1;
        this._nebbiaBase = scena.fogDensity || 0.0032;
        this._tempo = 0;
        this.vento = BABYLON.Vector3.Zero();
        this._basiScena = {
            nebbia: scena.fogColor.clone(), sfondo: scena.clearColor.clone(),
            cielo: this.o.cielo ? this.o.cielo.intensity : 0, sole: this.o.sole ? this.o.sole.intensity : 0
        };
        if (this.o.paesaggio) this.o.paesaggio.meteo = this;
        this._tex = MeteoNatale._fiocco(scena);
        this._preparaFiocchi();
        this._preparaTurbine();
        this._preparaNuvole();
        this.applica();
        this._osservatore = scena.onBeforeRenderObservable.add(() => this._aggiorna());
    }

    static _fiocco(scena) {
        // fiocco morbido
        const t = new BABYLON.DynamicTexture('FioccoMeteo', 32, scena, false);
        const c = t.getContext(), g = c.createRadialGradient(16, 16, 0, 16, 16, 16);
        g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.45, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = g; c.fillRect(0, 0, 32, 32); t.hasAlpha = true; t.update();
        return t;
    }

    get particelle() {
        // per la moviola del replay
        return [this.fiocchi, this.turbine];
    }

    _preparaFiocchi() {
        // nevicata in un volume che segue la camera e si sposta controvento
        const ps = new BABYLON.ParticleSystem('NevicataMeteo', 9000, this.scena);
        ps.particleTexture = this._tex;
        ps.emitter = BABYLON.Vector3.Zero();
        ps.minEmitBox = new BABYLON.Vector3(-45, 0, -45); ps.maxEmitBox = new BABYLON.Vector3(45, 4, 45);
        ps.minEmitPower = 1; ps.maxEmitPower = 1;
        ps.minLifeTime = 6; ps.maxLifeTime = 9;
        ps.color1 = new BABYLON.Color4(1, 1, 1, 0.9); ps.color2 = new BABYLON.Color4(0.9, 0.95, 1, 0.7);
        ps.colorDead = new BABYLON.Color4(1, 1, 1, 0);
        ps.blendMode = BABYLON.ParticleSystem.BLENDMODE_STANDARD;
        ps.minAngularSpeed = -2; ps.maxAngularSpeed = 2;
        ps.start();
        this.fiocchi = ps;
    }

    _preparaTurbine() {
        // neve sollevata dal vento a filo del suolo, in strisce allungate
        const ps = new BABYLON.ParticleSystem('NeveVento', 1600, this.scena);
        ps.particleTexture = this._tex;
        ps.emitter = BABYLON.Vector3.Zero();
        ps.minEmitBox = new BABYLON.Vector3(-30, 0, -30); ps.maxEmitBox = new BABYLON.Vector3(30, 0.6, 30);
        ps.minEmitPower = 1; ps.maxEmitPower = 1;
        ps.minLifeTime = 1.2; ps.maxLifeTime = 2.6;
        ps.addSizeGradient(0, 0.15, 0.3); ps.addSizeGradient(1, 0.5, 1.1);
        ps.addColorGradient(0, new BABYLON.Color4(1, 1, 1, 0));
        ps.addColorGradient(0.2, new BABYLON.Color4(0.95, 0.97, 1, 0.32));
        ps.addColorGradient(1, new BABYLON.Color4(0.95, 0.97, 1, 0));
        ps.billboardMode = BABYLON.ParticleSystem.BILLBOARDMODE_STRETCHED;
        ps.gravity = new BABYLON.Vector3(0, -0.4, 0);
        ps.blendMode = BABYLON.ParticleSystem.BLENDMODE_STANDARD;
        ps.emitRate = 0;
        ps.start();
        this.turbine = ps;
    }

    _preparaNuvole() {
        // cupola di nuvole trasparente appena dentro quella del cielo
        const sc = this.scena, R = this.o.raggioNuvole;
        const m = BABYLON.MeshBuilder.CreateSphere('NuvoleMeteo', { diameter: 2 * R, segments: 20, sideOrientation: BABYLON.Mesh.BACKSIDE }, sc);
        const mat = new BABYLON.StandardMaterial('NuvoleMeteo', sc);
        mat.disableLighting = true; mat.fogEnabled = false;
        mat.diffuseColor = BABYLON.Color3.Black(); mat.specularColor = BABYLON.Color3.Black();
        mat.emissiveColor = BABYLON.Color3.White();
        this._texNuvole = new BABYLON.DynamicTexture('NuvoleDipinte', { width: 1024, height: 512 }, sc, true);
        this._texNuvole.hasAlpha = true;
        mat.opacityTexture = this._texNuvole;
        m.material = mat; m.infiniteDistance = true; m.isPickable = false;
        this.nuvole = m; this.matNuvole = mat;
        this._nuvoleDipinte = -1; this._nebbiaDipinta = -1;
    }

    _dipingiNuvole(copertura, foschia) {
        // banchi di nuvole piu' fitti verso l'orizzonte; con copertura alta il cielo si chiude
        const t = this._texNuvole, c = t.getContext(), W = 1024, H = 512;
        c.clearRect(0, 0, W, H);
        const coperto = Math.max(this._liscio(0.5, 1, copertura) * 0.92, foschia * 0.85);
        if (coperto > 0.01) {
            const g = c.createLinearGradient(0, 0, 0, H / 2);
            g.addColorStop(0, `rgba(255,255,255,${(coperto * 0.85).toFixed(3)})`);
            g.addColorStop(1, `rgba(255,255,255,${Math.min(1, coperto * 1.1).toFixed(3)})`);
            c.fillStyle = g; c.fillRect(0, 0, W, H / 2 + 6);
        }
        let seme = 11;
        const caso = () => { seme = (seme * 16807) % 2147483647; return (seme - 1) / 2147483646; };
        const n = Math.round(30 + 420 * copertura);
        for (let i = 0; i < n; i++) {
            const x = caso() * W, v = Math.pow(caso(), 0.7), y = H / 2 - v * H * 0.46;
            const r = (18 + caso() * 70) * (0.6 + v * 0.8);
            const a = (0.18 + 0.4 * copertura) * (0.5 + 0.5 * caso());
            for (const dx of [0, -W, W]) {
                if (x + dx < -r * 2.4 || x + dx > W + r * 2.4) continue;
                c.save(); c.translate(x + dx, y); c.scale(2.4, 1);
                const gr = c.createRadialGradient(0, 0, 0, 0, 0, r);
                gr.addColorStop(0, `rgba(255,255,255,${a.toFixed(3)})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
                c.fillStyle = gr; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill();
                c.restore();
            }
        }
        t.update(false);
        this._nuvoleDipinte = copertura; this._nebbiaDipinta = foschia;
    }

    _liscio(a, b, x) {
        // smoothstep
        const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
        return t * t * (3 - 2 * t);
    }

    _atmosfera() {
        // valori di base dell'atmosfera corrente (dal paesaggio, altrimenti quelli iniziali della scena)
        const p = this.o.paesaggio;
        if (p && p._a) return { nome: p.atmosfera, nebbia: p._a.nebbia, sole: p._a.sole.intensita, cielo: p._a.cielo.intensita };
        const b = this._basiScena;
        return { nome: 'giorno', nebbia: [b.nebbia.r, b.nebbia.g, b.nebbia.b], sole: b.sole, cielo: b.cielo };
    }

    imposta(valori) {
        // nuovi valori 0..1 (anche parziali)
        Object.keys(valori || {}).forEach(k => { if (k in this.valori) this.valori[k] = Math.max(0, Math.min(1, +valori[k])); });
        this.applica();
        return this.valori;
    }

    usaPreset(nome) {
        // combinazione pronta
        const p = MeteoNatale.PRESET[nome];
        if (p) this.imposta(p);
        return this.valori;
    }

    applicaQualita(v) {
        // collegamento con QualitaGrafica: densita' delle particelle e nebbia di base
        if (v.particelle !== undefined) this._scala = v.particelle;
        if (v.distanzaVisiva) this._nebbiaBase = 1.6 / v.distanzaVisiva;
        this.applica();
    }

    riapplica() {
        // dopo un cambio di atmosfera
        this.applica();
    }

    applica() {
        // traduce i valori in nebbia, luci, nuvole, quantita' di particelle
        const sc = this.scena, v = this.valori, a = this._atmosfera(), C3 = BABYLON.Color3;
        const grigi = { giorno: [0.82, 0.84, 0.88], tramonto: [0.58, 0.5, 0.55], notte: [0.16, 0.19, 0.28] };
        const grigio = grigi[a.nome] || grigi.giorno;
        if (sc.fogMode !== BABYLON.Scene.FOGMODE_NONE) sc.fogDensity = this._nebbiaBase * (0.75 + 3.4 * Math.pow(v.nebbia, 1.3) + 1.6 * Math.pow(v.neve, 1.5));
        const k = Math.min(1, 0.55 * v.nebbia + 0.3 * v.nuvole + 0.3 * v.neve);
        const fc = new C3(a.nebbia[0] + (grigio[0] - a.nebbia[0]) * k, a.nebbia[1] + (grigio[1] - a.nebbia[1]) * k, a.nebbia[2] + (grigio[2] - a.nebbia[2]) * k);
        sc.fogColor = fc;
        sc.clearColor = new BABYLON.Color4(fc.r, fc.g, fc.b, 1);
        if (this.o.sole) this.o.sole.intensity = a.sole * Math.max(0.25, 1 - 0.6 * v.nuvole - 0.15 * v.nebbia);
        if (this.o.cielo) this.o.cielo.intensity = a.cielo * (a.nome === 'giorno' ? 1 + 0.12 * v.nuvole : 1 - 0.1 * v.nuvole);
        const p = this.o.paesaggio;
        if (p && p.luna && p._a) {
            const vis = 1 - this._liscio(0.4, 0.9, Math.max(v.nuvole, v.nebbia));
            p.luna.setEnabled(!!p._a.luna && vis > 0.02);
            p.luna.visibility = vis;
        }
        const colori = { giorno: [[0.97, 0.98, 1], [0.66, 0.68, 0.72]], tramonto: [[0.98, 0.74, 0.64], [0.52, 0.44, 0.5]], notte: [[0.24, 0.27, 0.38], [0.14, 0.16, 0.23]] };
        const [chiaro, scuro] = colori[a.nome] || colori.giorno;
        const q = this._liscio(0.3, 1, v.nuvole);
        let nc = new C3(chiaro[0] + (scuro[0] - chiaro[0]) * q, chiaro[1] + (scuro[1] - chiaro[1]) * q, chiaro[2] + (scuro[2] - chiaro[2]) * q);
        nc = C3.Lerp(nc, fc, Math.min(1, v.nebbia * 0.9));
        this.matNuvole.emissiveColor = nc;
        if (Math.abs(this._nuvoleDipinte - v.nuvole) > 0.015 || Math.abs(this._nebbiaDipinta - v.nebbia) > 0.015) this._dipingiNuvole(v.nuvole, v.nebbia);
        this.nuvole.setEnabled(v.nuvole > 0.02 || v.nebbia > 0.05);
        const s = this._scala;
        this.fiocchi.emitRate = 2400 * Math.pow(v.neve, 1.35) * s;
        this.fiocchi.minSize = 0.05 + 0.04 * v.neve; this.fiocchi.maxSize = 0.12 + 0.1 * v.neve;
        if (this.fiocchi.emitRate <= 0.5) this.fiocchi.emitRate = 0;
    }

    _aggiorna() {
        // raffiche, direzione dei fiocchi, volumi che seguono la camera, nuvole che scorrono
        const sc = this.scena, cam = sc.activeCamera, V = BABYLON.Vector3;
        const dt = Math.min(0.1, sc.getEngine().getDeltaTime() / 1000) * (sc.scalaTempo === undefined ? 1 : sc.scalaTempo);
        this._tempo += dt;
        const t = this._tempo, v = this.valori;
        const raffica = v.vento * (1 + 0.35 * Math.sin(t * 0.6) + 0.2 * Math.sin(t * 1.7 + 1.3) + 0.1 * Math.sin(t * 4.1));
        const ang = this.o.direzioneVento + 0.25 * Math.sin(t * 0.07);
        const forza = raffica * this.o.ventoMassimo;
        this.vento.set(Math.cos(ang) * forza, 0, Math.sin(ang) * forza);
        const W = this.vento;
        const f = this.fiocchi;
        f.direction1.set(W.x * 0.85 - 0.4, -1.6, W.z * 0.85 - 0.4);
        f.direction2.set(W.x * 1.1 + 0.4, -2.6, W.z * 1.1 + 0.4);
        const allarga = 45 + W.length() * 3;
        f.minEmitBox.set(-allarga, 0, -allarga); f.maxEmitBox.set(allarga, 4, allarga);
        if (cam) {
            const p = cam.globalPosition || cam.position;
            f.emitter.set(p.x - W.x * 4.5, p.y + 16, p.z - W.z * 4.5);
        }
        const tu = this.turbine;
        const base = this.o.slitta ? this.o.slitta.radice.getAbsolutePosition() : (cam ? cam.position : V.Zero());
        tu.emitter.set(base.x - W.x * 1.5, base.y + 0.05, base.z - W.z * 1.5);
        tu.direction1.set(W.x * 0.9, 0.1, W.z * 0.9); tu.direction2.set(W.x * 1.3, 0.6, W.z * 1.3);
        tu.emitRate = 900 * Math.pow(Math.max(0, raffica - 0.22), 1.2) * this._scala;
        this.nuvole.rotation.y += W.length() * dt * 0.0005;
        if (this.o.paesaggio && this.o.paesaggio.impostaVento) this.o.paesaggio.impostaVento(W);
    }

    stato() {
        // valori correnti e vento istantaneo
        return Object.assign({}, this.valori, { ventoKmh: Math.round(this.vento.length() * 3.6) });
    }

    distruggi() {
        // rimozione
        this.scena.onBeforeRenderObservable.remove(this._osservatore);
        this.fiocchi.dispose(); this.turbine.dispose(); this.nuvole.dispose();
        if (this.o.paesaggio) this.o.paesaggio.meteo = null;
    }
}

if (typeof window !== 'undefined') window.MeteoNatale = MeteoNatale;
