/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * GuidaHavok.js v1.7 - dinamica delle vetture con Havok: spinta, aderenza, sterzo, profilo per vettura,
 * spinta supplementare (turbina) e derapata controllata con angolo di deriva (anche dosata col gas); potenziamenti esterni (turbo, guasto);
 * contatto col fondo che tiene conto della pendenza e vettura che si adagia sulle salite lunghe;
 * dinamica propria della vettura (impennata della moto), controllo in volo e atterraggi duri
 */

class GuidaHavok {

    constructor(scena, slitta, opzioni = {}) {
        // corpo rigido invisibile con la slitta agganciata sopra
        this.scena = scena;
        this.slitta = slitta;
        this.o = Object.assign({
            massa: 220,
            forzaMassima: 1650,
            attritoNeve: 0.03,
            resistenzaAria: 0.68,
            aderenzaLaterale: 6.5,
            derapataSopra: 18,
            sterzataMassima: 1.6,
            velocitaSterzoPieno: 7,
            riduzioneSterzo: 0.3,
            sterzoInAria: 0.35,
            velocitaRiferimento: 42,
            toccoTerra: 0.62,
            affondamento: 0.025,
            rigidezzaSospensione: 220,
            smorzamentoSospensione: 14,
            prontezzaSterzo: 6,
            frenata: 7.5,
            spintaRetro: 260,
            raddrizzamento: 2.5,
            adattaPendenza: 6,
            passoVariabile: true,
            derapata: null,
            controlloVolo: null
        }, slitta.profiloGuida || {}, opzioni);
        this.assistito = false;
        this.potenziamento = null;
        this.atterraggioDuro = 0;
        const V = BABYLON.Vector3;
        this.corpo = BABYLON.MeshBuilder.CreateBox('CorpoSlitta_' + slitta.radice.name, { width: 1.1, height: 0.9, depth: 2.5 }, scena);
        this.corpo.isVisible = false;
        this.corpo.isPickable = false;
        this.corpo.rotationQuaternion = BABYLON.Quaternion.Identity();
        this.aggregato = new BABYLON.PhysicsAggregate(this.corpo, BABYLON.PhysicsShapeType.BOX,
            { mass: this.o.massa, friction: 0.02, restitution: 0.05 }, scena);
        this.fisico = this.aggregato.body;
        this.aggregato.shape.filterMembershipMask = 4;
        this.inPausa = false;
        const m = this.o.massa, w = 1.1, h = 0.9, d = 2.5;
        this.fisico.setMassProperties({
            mass: m, centerOfMass: new V(0, -0.28, 0),
            inertia: new V(m / 12 * (h * h + d * d), m / 12 * (w * w + d * d), m / 12 * (w * w + h * h)),
            inertiaOrientation: BABYLON.Quaternion.Identity()
        });
        this.fisico.setLinearDamping(0.0);
        this.fisico.setAngularDamping(0.5);
        slitta.radice.parent = this.corpo;
        slitta.radice.position.set(0, -0.45, 0);
        slitta.radice.rotationQuaternion = null;
        slitta.radice.rotation.set(0, 0, 0);
        this.comandi = { gas: 0, freno: 0, sterzo: 0 };
        this._sterzo = 0;
        this.velocitaAvanti = 0;
        this.aTerra = false;
        this.tempoInAria = 0;
        this.ultimoVolo = 0;
        this._vyPrima = 0;
        this._sosp = 0;
        this._sospV = 0;
        this._drift = 0;
        this.angoloDeriva = 0;
        this.inDerapata = 0;
        this._esito = new BABYLON.PhysicsRaycastResult();
        this._osservatore = scena.onBeforePhysicsObservable.add(() => this._passo());
        if (this.o.passoVariabile && !scena._passoFisicoNoel) {
            scena._passoFisicoNoel = scena.onBeforeRenderObservable.add(() => {
                const pe = scena.getPhysicsEngine();
                if (pe) pe.setTimeStep(Math.min(Math.max(scena.getEngine().getDeltaTime() / 1000, 1 / 240), 1 / 30));
            });
        }
    }

    impostaComandi(gas, freno, sterzo) {
        // ingressi del giocatore o dell'avversario automatico: gas 0..1, freno 0..1, sterzo -1..1
        const valido = x => (typeof x === 'number' && isFinite(x)) ? x : 0;
        this.comandi.gas = Math.max(0, Math.min(1, valido(gas)));
        this.comandi.freno = Math.max(0, Math.min(1, valido(freno)));
        this.comandi.sterzo = Math.max(-1, Math.min(1, valido(sterzo)));
    }

    riposiziona(posizione, rotazioneY) {
        // teletrasporto con velocita' azzerate (griglia, rientro in pista)
        const V = BABYLON.Vector3;
        this.fisico.disablePreStep = false;
        this.corpo.position.copyFrom(posizione).addInPlace(new V(0, 0.5, 0));
        this.corpo.rotationQuaternion = BABYLON.Quaternion.FromEulerAngles(0, rotazioneY, 0);
        this.fisico.setLinearVelocity(V.Zero());
        this.fisico.setAngularVelocity(V.Zero());
        this.scena.onAfterPhysicsObservable.addOnce(() => { this.fisico.disablePreStep = true; });
    }

    _passo() {
        // forze di un passo fisico
        const V = BABYLON.Vector3, o = this.o, s = this.slitta;
        if (this.inPausa) return;
        const motore = this.scena.getPhysicsEngine();
        const dt = motore ? motore.getTimeStep() : 1 / 60;
        if (!dt) return;
        const q = this.corpo.rotationQuaternion;
        const avanti = V.Forward().applyRotationQuaternion(q);
        const destra = V.Right().applyRotationQuaternion(q);
        const alto = V.Up().applyRotationQuaternion(q);
        const centro = this.corpo.getAbsolutePosition();
        const vel = this.fisico.getLinearVelocity();

        const da = centro.add(alto.scale(0.1));
        motore.raycastToRef(da, da.subtract(alto.scale(o.controlloVolo ? 2.2 : 1.3)), this._esito, { collideWith: 3, ignoreBody: this.fisico });
        const eraInAria = !this.aTerra;
        let inclinazioneFondo = 0;
        if (this._esito.hasHit) {
            const c = Math.min(1, Math.abs(V.Dot(this._esito.hitNormalWorld, alto)));
            inclinazioneFondo = Math.sqrt(1 - c * c);
        }
        this.aTerra = this._esito.hasHit && this._esito.hitDistance <= o.toccoTerra + 1.3 * inclinazioneFondo;
        if (this.aTerra) {
            if (eraInAria && this.tempoInAria > 0.12) {
                this.ultimoVolo = this.tempoInAria;
                this._sospV += Math.max(-0.9, Math.min(0, this._vyPrima * 0.06));
                const volo = o.controlloVolo;
                if (volo && this.tempoInAria > 0.35) {
                    const storto = Math.acos(Math.min(1, Math.abs(V.Dot(this._esito.hitNormalWorld, alto))));
                    if (storto > volo.atterraggioDuro) {
                        const perdita = Math.min(0.55, (storto - volo.atterraggioDuro) * 1.6 + 0.2);
                        this.fisico.setLinearVelocity(vel.scale(1 - perdita));
                        this.atterraggioDuro = 1;
                        if (s.alAtterraggioDuro) s.alAtterraggioDuro(perdita);
                    }
                }
            }
            this.tempoInAria = 0;
        } else {
            this.tempoInAria += dt;
        }
        this._vyPrima = vel.y;
        this.atterraggioDuro = Math.max(0, this.atterraggioDuro - dt);
        const accS = -o.rigidezzaSospensione * this._sosp - o.smorzamentoSospensione * this._sospV;
        this._sospV += accS * dt;
        this._sosp = Math.max(-0.16, Math.min(0.08, this._sosp + this._sospV * dt));
        s.radice.position.y = -0.45 - (this.aTerra ? o.affondamento : 0) + this._sosp;
        s.radice.rotation.x = -this._sosp * 0.8;
        const normale = this.aTerra ? this._esito.hitNormalWorld.clone() : V.Up();

        let piano = avanti.subtract(normale.scale(V.Dot(avanti, normale))).normalize();
        const vA = V.Dot(vel, avanti);
        const vL = V.Dot(vel, destra);
        this.velocitaAvanti = vA;
        const proprio = s.dinamica ? (s.dinamica(this, dt, { vA, vL, aTerra: this.aTerra, normale }) || {}) : {};
        const pot = this.potenziamento;
        let fSpinta = proprio.spinta === undefined ? 1 : proprio.spinta;
        if (pot && pot.tipo === 'guasto') fSpinta *= pot.spinta === undefined ? 0.1 : pot.spinta;
        if (proprio.frenaDi) this.fisico.setLinearVelocity(vel.scale(1 - proprio.frenaDi));

        s.impostaAcceleratore(this.comandi.gas);
        let forza = piano.scale(s.spinta() * o.forzaMassima * fSpinta);
        if (s.forzaExtra) forza.addInPlace(piano.scale(s.forzaExtra(vA, this.comandi.gas, dt, o) * fSpinta));
        const beta = Math.atan2(vL, Math.max(2, Math.abs(vA)));
        this.angoloDeriva = beta;
        let presaRelativa = 1, sovrasterzo = 1, controsterzo = 0, conserva = 0;
        if (o.derapata) {
            const d = o.derapata;
            const liscio = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
            const dosaggio = d.gas ? (1 - d.gas) + d.gas * this.comandi.gas : 1;
            const voglia = this.aTerra ? liscio(d.soglia, d.soglia + 8, vA) * liscio(d.sterzoMinimo, 1, Math.abs(this._sterzo)) * dosaggio : 0;
            this._drift += (voglia - this._drift) * (1 - Math.exp(-dt / (voglia > this._drift ? 0.25 : 0.55)));
            presaRelativa = 1 - (1 - d.aderenza) * this._drift;
            if (d.gas && this.aTerra) presaRelativa *= 1 + (1 - this.comandi.gas) * d.gas * 0.8;
            if (Math.abs(beta) > d.angoloMassimo) presaRelativa *= 1 + (Math.abs(beta) - d.angoloMassimo) * 8;
            sovrasterzo = 1 + (d.sovrasterzo - 1) * this._drift * (d.gas ? 0.35 + 0.9 * this.comandi.gas : 1);
            controsterzo = (d.controsterzo || 0) * beta * this._drift;
            conserva = (d.conserva || 0) * this._drift;
        }
        this.inDerapata = this._drift;
        if (proprio.presa !== undefined) presaRelativa *= proprio.presa;
        if (this.aTerra) {
            const segno = Math.sign(vA);
            forza.addInPlace(piano.scale(-segno * o.attritoNeve * o.massa * 9.81 * Math.min(1, Math.abs(vA) * 2)));
            if (this.comandi.freno > 0) {
                if (vA > 0.8) forza.addInPlace(piano.scale(-o.frenata * o.massa * this.comandi.freno));
                else forza.addInPlace(piano.scale(-o.spintaRetro * this.comandi.freno));
            }
            const presa = vL * o.massa * (1 - Math.exp(-dt * presaRelativa * (Math.abs(vL) > o.derapataSopra ? o.aderenzaLaterale * 0.4 : o.aderenzaLaterale)));
            this.fisico.applyImpulse(destra.scale(-presa), centro);
            if (conserva > 0 && vA > 1) this.fisico.applyImpulse(piano.scale(conserva * Math.abs(presa) * Math.min(1.2, Math.abs(vL) / vA)), centro);
        }
        let fAria = proprio.aria === undefined ? 1 : proprio.aria;
        if (pot && pot.tipo === 'guasto') fAria *= pot.aria || 2;
        if (pot && pot.tipo === 'turbo') {
            // col gas il turbo porta qualsiasi vettura verso la sua velocita', con la resistenza dell'aria quasi annullata; mollando il gas la spinta cessa
            const manca = (pot.velocita || 83.3) - vA, gas = this.comandi.gas;
            if (manca > 0 && gas > 0.05) {
                fAria *= 1 - 0.8 * gas;
                if (this.aTerra) forza.addInPlace(piano.scale(o.massa * gas * Math.min(pot.accelerazione || 24, 3 + manca * 0.9)));
            }
        }
        forza.addInPlace(avanti.scale(-o.resistenzaAria * fAria * vA * Math.abs(vA)));
        const volo = o.controlloVolo;
        let staccato = volo && !this.aTerra && this.tempoInAria > 0.08;
        if (staccato && this._esito.hasHit) {
            const cosT = Math.min(1, Math.abs(V.Dot(alto, V.Up()))), sinT = Math.sqrt(1 - cosT * cosT);
            const spigolo = 1.25 * sinT + 0.45 * cosT;
            staccato = centro.y - this._esito.hitPointWorld.y - spigolo > 0.3;
        }
        if (staccato) forza.addInPlace(destra.scale(this.comandi.sterzo * volo.laterale * o.massa));
        this.fisico.applyForce(forza, centro);

        this._sterzo += (this.comandi.sterzo - this._sterzo) * (1 - Math.exp(-dt * o.prontezzaSterzo));
        const efficacia = Math.min(1, Math.abs(vA) / o.velocitaSterzoPieno) * (1 - o.riduzioneSterzo * Math.min(1, Math.abs(vA) / o.velocitaRiferimento));
        const imbardata = (this._sterzo * o.sterzataMassima * efficacia * sovrasterzo * (proprio.sterzo === undefined ? 1 : proprio.sterzo) + controsterzo) * (vA >= 0 ? 1 : -1);
        const om = this.fisico.getAngularVelocity();
        const omAlto = V.Dot(om, alto);
        let nuova = om.subtract(alto.scale(omAlto));
        if (this.aTerra) {
            nuova.scaleInPlace(0.85);
            nuova.addInPlace(V.Cross(alto, normale).scale(o.adattaPendenza));
            nuova.addInPlace(alto.scale(omAlto + (imbardata - omAlto) * (1 - Math.exp(-dt * 10))));
        } else {
            nuova.scaleInPlace(0.995);
            nuova.addInPlace(alto.scale(omAlto + (imbardata * o.sterzoInAria - omAlto) * (1 - Math.exp(-dt * 3))));
            if (staccato) {
                const omDestra = V.Dot(nuova, destra);
                const muso = Math.asin(Math.max(-1, Math.min(1, avanti.y)));
                let voluto = (this.comandi.gas - this.comandi.freno) * volo.beccheggio;
                if ((voluto > 0 && muso < -volo.angoloMassimo) || (voluto < 0 && muso > volo.angoloMassimo)) voluto = 0;
                nuova.addInPlace(destra.scale((voluto - omDestra) * (1 - Math.exp(-dt * 4))));
            }
        }
        const raddrizza = V.Cross(alto, V.Up());
        const soglia = volo && !this.aTerra ? Math.cos(volo.angoloMassimo) : 0.92;
        if (V.Dot(alto, V.Up()) < soglia) nuova.addInPlace(raddrizza.scale(o.raddrizzamento));
        this.fisico.setAngularVelocity(nuova);

        s.impostaVelocita(vA);
        s.impostaSterzo(this._sterzo);
        s.impostaStop(this.comandi.freno > 0.05 && vA > 0.5);
    }

    istantanea() {
        // stato completo del corpo per riprendere esattamente da qui (replay, pausa)
        return {
            posizione: this.corpo.position.clone(), rotazione: this.corpo.rotationQuaternion.clone(),
            lineare: this.fisico.getLinearVelocity().clone(), angolare: this.fisico.getAngularVelocity().clone(),
            sospensione: [this._sosp, this._sospV], sterzo: this._sterzo
        };
    }

    sospendi() {
        // il corpo diventa animato: segue la trasformazione impostata dal replay, niente forze
        if (this.inPausa) return;
        this._salvata = this.istantanea();
        this.inPausa = true;
        this.fisico.setMotionType(BABYLON.PhysicsMotionType.ANIMATED);
        this.fisico.disablePreStep = false;
    }

    riprendi(stato) {
        // ritorno alla dinamica dallo stato indicato (di default quello salvato alla sospensione)
        const st = stato || this._salvata;
        if (!st) return;
        const V = BABYLON.Vector3, m = this.o.massa, w = 1.1, h = 0.9, d = 2.5;
        this.corpo.position.copyFrom(st.posizione);
        this.corpo.rotationQuaternion.copyFrom(st.rotazione);
        this.fisico.setMotionType(BABYLON.PhysicsMotionType.DYNAMIC);
        this.fisico.setMassProperties({
            mass: m, centerOfMass: new V(0, -0.28, 0),
            inertia: new V(m / 12 * (h * h + d * d), m / 12 * (w * w + d * d), m / 12 * (w * w + h * h)),
            inertiaOrientation: BABYLON.Quaternion.Identity()
        });
        this.fisico.setLinearVelocity(st.lineare);
        this.fisico.setAngularVelocity(st.angolare);
        [this._sosp, this._sospV] = st.sospensione;
        this._sterzo = st.sterzo;
        this.inPausa = false;
        this.fisico.disablePreStep = false;
        this.scena.onAfterPhysicsObservable.addOnce(() => { this.fisico.disablePreStep = true; });
    }

    velocitaKmh() {
        // per il cruscotto
        return Math.abs(this.velocitaAvanti) * 3.6;
    }

    distruggi() {
        // rimozione del corpo fisico
        this.scena.onBeforePhysicsObservable.remove(this._osservatore);
        this.slitta.radice.parent = null;
        this.aggregato.dispose();
        this.corpo.dispose();
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = GuidaHavok;
if (typeof window !== 'undefined') window.GuidaHavok = GuidaHavok;
