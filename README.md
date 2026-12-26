# Santa's Race

![Santa's Race](asset/pista/gioco/locandina_santasrace.webp)

Corse natalizie in 3D che girano nel browser, dal telefono come dal computer. Puoi scegliere tra:
- **Vetture:** una slitta a elica, una slitta a turbina e una moto da neve.
- **Piloti:** tre, ognuno con le sue pose: Lady, Berny e Redcat.
- **Piste:** quattro: EASY RUN, SUPERSNOW, STARBLADE e TRIAL JUMP.

Puoi correre da solo, contro il PC oppure contro un altro giocatore in rete. Una cometa attraversa il cielo e lascia cadere pacchi regalo che danno secondi, li tolgono, rompono il motore o fanno partire un turbo fino a 300 km/h.

**Gioca subito:** https://lomazzi.github.io/santasrace/

<!-- galleria:inizio -->
## Galleria

| | |
|---|---|
| [![In griglia a SUPERSNOW: Lady contro Berny, tutti e due sulla Cat's Express](docs/immagini/01_partenza_easyrun.jpg)](docs/immagini/01_partenza_easyrun.jpg) | [![Il replay con la telecamera TV radente e la moviola](docs/immagini/02_corsa_easyrun_lady.jpg)](docs/immagini/02_corsa_easyrun_lady.jpg) |
| In griglia a SUPERSNOW: Lady contro Berny, tutti e due sulla Cat's Express | Il replay con la telecamera TV radente e la moviola |
| [![La Cat's Express a tutta turbina, all'inseguimento di Berny](docs/immagini/03_corsa_innesto_turbo.jpg)](docs/immagini/03_corsa_innesto_turbo.jpg) | [![La locandina di Santa's Race · Christmas 2026](docs/immagini/04-locandina-santasrace2026.jpg)](docs/immagini/04-locandina-santasrace2026.jpg) |
| La Cat's Express a tutta turbina, all'inseguimento di Berny | La locandina di Santa's Race · Christmas 2026 |
| [![Quattro piste da scegliere: EASY RUN, SUPERSNOW, STARBLADE e TRIAL JUMP](docs/immagini/05-piste-santasrace2026.jpg)](docs/immagini/05-piste-santasrace2026.jpg) |   |
| Quattro piste da scegliere: EASY RUN, SUPERSNOW, STARBLADE e TRIAL JUMP |   |
<!-- galleria:fine -->

Il gioco usa Babylon.js e la fisica Havok. Non servono framework né compilazione: sono file statici scritti a mano, e il server opzionale è PHP puro.

---

## Come si gioca

| | Computer | Telefono (in orizzontale) |
|---|---|---|
| Sterzo | A D oppure ← → | inclina il telefono |
| Gas / freno e retro | W S oppure ↑ ↓ | tocca a destra / a sinistra dello schermo |
| Telecamera | C (inseguimento, occhi, bordo, TV) | pulsante Camera |
| Replay con moviola | P | pulsante Replay |
| Rientro in pista / nuova corsa | R / N | pulsanti Rientro / Nuova corsa |
| Impostazioni / schermo libero | G / H | pulsante Impostazioni / icona dell'occhio |
| Salta il volo d'apertura | Spazio | tocco |

In moto il gas da fermo fa impennare, il freno chiude l'impennata e in volo gas e freno spostano il pilota avanti e indietro.

Sul telefono puoi aggiungere il gioco alla schermata Home: si apre a schermo intero, come un'app. Su iPhone è l'unico modo per avere lo schermo intero.

---

## Installarlo sul tuo server

### Solo il gioco (qualsiasi hosting)
Il gioco è fatto solo di file statici. Copia nel tuo sito `index.html` e la cartella `asset/`, anche in una sottocartella, e apri l'indirizzo. Funziona con nginx, Apache, un hosting condiviso o lo stesso GitHub Pages. Senza server le sfide in rete e le statistiche restano spente: lo decide `asset/sito.js`.

### Completo, con sfide in rete e statistiche (Ubuntu/Debian con nginx)
Servono nginx, PHP 8 (`php-cli` e `php-fpm`) e systemd.

```bash
cd /root
git clone https://github.com/lomazzi/santasrace.git
sudo bash santasrace/server/installa.sh --dominio tuosito.it --radice /var/www/tuosito.it/html --rete --statistiche
```

Cosa fa l'installatore:
- Copia il gioco in `https://tuosito.it/santasrace/`. Puoi cambiare l'indirizzo con `--percorso /giochi/santasrace`.
- Attiva il server delle sfide: PHP da riga di comando, gira come servizio systemd con un utente dinamico e accetta solo il tuo dominio.
- Prepara la pagina riservata delle statistiche. Ti chiede email e password; sul disco resta solo l'hash della password.
- Scrive il frammento nginx in `/etc/nginx/snippets/santasrace.conf`. Se nel blocco `server` del tuo dominio manca la riga `include snippets/santasrace.conf;`, te lo dice. Prima di ricaricare nginx esegue `nginx -t`: se la verifica fallisce, rimette il frammento di prima.

Le statistiche contano aperture, visitatori diversi, corse, piste, vetture, piloti e dispositivi. Non salvano mai indirizzi IP o dati personali: il visitatore viene riconosciuto con un'impronta che cambia ogni giorno, e il giorno dopo viene cancellata.

Per aggiornare: `git pull` e rilancia lo stesso comando. Le credenziali delle statistiche restano quelle di prima; per cambiarle aggiungi `--nuova-password`.

---

## Modificarlo

```
index.html                  porta al gioco
asset/sito.js               interruttori: rete e statistiche (true/false o un indirizzo)
asset/pista/gioco/          pagina del gioco, moduli di gara, piste e paesaggi (.glb + .json)
asset/pista/copertine/      immagini della galleria delle piste
asset/<vettura>/            noel_express, cats_express, blitzen_mx: modello .glb, comportamento e suono
asset/<pilota>/             lady, berny, redcat: modello .glb con scheletro e animazioni
asset/musica/               colonna sonora (christmas01.mp3)
server/                     installatore, server delle sfide, statistiche, frammenti nginx
docs/                       immagini del README, anteprima social e aggiorna_galleria.ps1
```

Alcuni punti da cui partire:
- **Moduli:** ogni modulo è una classe JavaScript in un solo file, senza dipendenze oltre Babylon.js. Il commento all'inizio di ogni funzione spiega cosa fa.
- **Vetture e piloti:** sono elencati in cima allo script di `asset/pista/gioco/index.html`, negli oggetti `VETTURE` e `PILOTI`. Un nuovo pilota deve avere lo stesso scheletro di Lady (28 ossa). Una nuova vettura deve esporre i punti `Attacco_Pilota` e `Presa_Volante_SX/DX`.
- **Musica:** puoi sostituirla con un tuo brano, lasciando lo stesso nome di file. Se il file manca, il gioco funziona lo stesso.
- **Prove in locale:** basta un server statico qualsiasi lanciato dalla cartella del repository, per esempio `python -m http.server 8000`, poi apri http://localhost:8000/. Aprire il file con un doppio clic non funziona, perché il browser blocca il caricamento dei modelli.

---

## Licenza

**PolyForm Noncommercial 1.0.0**: vedi [LICENSE](LICENSE).

Puoi:
- giocarci;
- installarlo sul tuo server;
- studiarlo e modificarlo;
- condividerlo, anche modificato.

Tutto questo va bene per qualsiasi uso non commerciale: personale, scolastico, associativo o di ricerca. Venderlo, inserirlo in un prodotto o in un servizio a pagamento, o usarlo per fare pubblicità richiede il mio permesso scritto: scrivimi.

Le librerie e i caratteri di terze parti mantengono le loro licenze: vedi [TERZE_PARTI.md](TERZE_PARTI.md).

Progettato e redatto da **Lomazzi Federico**.

---

### In English

Santa's Race is a 3D Christmas racing game for the browser, built with Babylon.js and Havok and made only of hand-written static files. Play it at https://lomazzi.github.io/santasrace/, or copy `index.html` and `asset/` to any web host. On Ubuntu/Debian with nginx and PHP 8, `server/installa.sh` also sets up 1-vs-1 online races and a private, privacy-friendly stats page. It is free for noncommercial use under PolyForm Noncommercial 1.0.0; commercial use needs written permission.
