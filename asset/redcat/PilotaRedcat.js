/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * PilotaRedcat.js v1.0 - pilota "Redcat" (gattone rosso tigrato) con casco jet rosso
 * stessi movimenti di Lady, ma da gatto: testa che resta in bolla, reazioni piu' pronte, coda lunga che fa da contrappeso
 */

class PilotaRedcat extends PilotaLady {

    constructor(scena, slitta, radiceGltf, opzioni = {}) {
        // impostazioni del gattone: molle rapide, piega decisa in curva, testa stabile
        super(scena, slitta, radiceGltf, Object.assign({
            nomeNodo: 'Redcat',
            nome: 'Redcat',
            inclinazioneCurva: 0.2,
            compensazioneTesta: 0.75,
            inclinazioneAccelerazione: 0.02,
            pulsazioneMolla: 9.6,
            smorzamentoMolla: 0.46,
            ventoMassimo: 22,
            pieghevoleMoto: 0.16,
            chinoMoto: 0.44,
            occhio: [0, 0.93, 0.30]
        }, opzioni));
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = PilotaRedcat;
if (typeof window !== 'undefined') window.PilotaRedcat = PilotaRedcat;
