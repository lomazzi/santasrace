/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * ComandiInclinazione.js v1.1 - guida col telefono: inclinazione laterale = sterzo, in avanti = gas, indietro = freno
 */

class ComandiInclinazione {

    static disponibile() {
        // sensore di movimento presente nel browser
        return typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
    }

    static async permesso() {
        // iOS chiede il consenso, da richiedere dentro un tocco
        const D = window.DeviceMotionEvent;
        if (D && typeof D.requestPermission === 'function') {
            try { return (await D.requestPermission()) === 'granted'; } catch (e) { return false; }
        }
        return ComandiInclinazione.disponibile();
    }

    constructor(opzioni = {}) {
        // angoli in gradi: oltre angoloSterzo lo sterzo e' pieno, oltre angoloGas gas o freno sono pieni
        // sensibilita (sterzo) e sensibilitaGas (gas e freno) dividono i rispettivi angoli: 2 = basta meta' inclinazione
        this.o = Object.assign({ sensibilita: 1, sensibilitaGas: 1, angoloSterzo: 24, angoloGas: 16, zonaMorta: 3, zonaMortaGas: 5, invertiBeccheggio: false, filtro: 0.25 }, opzioni);
        this.attiva = false;
        this._g = null;
        this._neutro = null;
        this.ultimoCampione = 0;
        this._ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        this._ascolta = e => this._campione(e);
        this._rotazione = () => { this._neutro = null; setTimeout(() => this.calibra(), 400); };
    }

    avvia() {
        // inizia ad ascoltare il sensore
        if (this.attiva) return;
        this.attiva = true;
        addEventListener('devicemotion', this._ascolta);
        addEventListener('orientationchange', this._rotazione);
        if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', this._rotazione);
    }

    ferma() {
        // smette di ascoltare
        this.attiva = false;
        removeEventListener('devicemotion', this._ascolta);
        removeEventListener('orientationchange', this._rotazione);
        if (screen.orientation && screen.orientation.removeEventListener) screen.orientation.removeEventListener('change', this._rotazione);
    }

    _angoloSchermo() {
        // rotazione dello schermo rispetto al telefono in verticale
        const a = screen.orientation && typeof screen.orientation.angle === 'number' ? screen.orientation.angle : (window.orientation || 0);
        return a * Math.PI / 180;
    }

    _campione(e) {
        // gravita' filtrata, riportata agli assi dello schermo (x a destra, y in alto, z verso chi guarda)
        const g = e.accelerationIncludingGravity;
        if (!g || g.x === null) return;
        const a = this._angoloSchermo(), c = Math.cos(a), s = Math.sin(a);
        const x = g.x * c - g.y * s, y = g.x * s + g.y * c, z = g.z;
        const k = this.o.filtro;
        if (!this._g) this._g = { x, y, z };
        else { this._g.x += (x - this._g.x) * k; this._g.y += (y - this._g.y) * k; this._g.z += (z - this._g.z) * k; }
        this.ultimoCampione = performance.now();
        if (!this._neutro) this.calibra();
    }

    _angoli() {
        // rollio (rotazione nel piano dello schermo) e beccheggio (schermo verso l'alto o verso chi guarda)
        const g = this._g;
        const rollio = Math.atan2(g.x, g.y) * 180 / Math.PI;
        const beccheggio = Math.atan2(g.z, Math.hypot(g.x, g.y)) * 180 / Math.PI * (this._ios ? -1 : 1);
        return { rollio, beccheggio };
    }

    calibra() {
        // la posizione attuale diventa quella neutra
        if (!this._g) return false;
        this._neutro = this._angoli();
        return true;
    }

    angoliPieni() {
        // gradi oltre la zona morta per avere sterzo e gas o freno al massimo, con le sensibilita' attuali
        return { sterzo: this.o.angoloSterzo / this.o.sensibilita, gas: this.o.angoloGas / this.o.sensibilitaGas };
    }

    get pronto() {
        // dati recenti dal sensore
        return this.attiva && this._g && performance.now() - this.ultimoCampione < 1500;
    }

    comandi() {
        // { sterzo -1..1, gas 0..1, freno 0..1 }
        if (!this.pronto || !this._neutro) return { sterzo: 0, gas: 0, freno: 0, valido: false };
        const a = this._angoli(), n = this._neutro, o = this.o;
        let dr = a.rollio - n.rollio;
        if (dr > 180) dr -= 360; if (dr < -180) dr += 360;
        const db = (a.beccheggio - n.beccheggio) * (o.invertiBeccheggio ? -1 : 1);
        const morta = (v, z) => Math.sign(v) * Math.max(0, Math.abs(v) - z);
        const sterzo = Math.max(-1, Math.min(1, -morta(dr, o.zonaMorta) / (o.angoloSterzo / o.sensibilita)));
        const avanti = morta(db, o.zonaMortaGas) / (o.angoloGas / o.sensibilitaGas);
        return { sterzo, gas: Math.max(0, Math.min(1, avanti)), freno: Math.max(0, Math.min(1, -avanti)), valido: true };
    }
}

if (typeof window !== 'undefined') window.ComandiInclinazione = ComandiInclinazione;
