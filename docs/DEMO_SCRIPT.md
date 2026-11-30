# Munshi demo video script (target 2:40, hard limit 3:00)

Team Billionaire. Code by Abhishek Kumar. Upload to YouTube as public or unlisted. The round rules say 3 minutes or less, so aim for 2:40 and never go past 2:55.

Every spoken line, button label and number below was checked against the app source (`src/web/components/*`, `src/shared/demo.ts`) and the real engine on 28 Nov 2026; the labels were updated for the new layout on 30 Nov and the core lines are run by the browser tests. Hindi read-backs are what the engine actually returns.

## 0. Before you press record

1. **Any day works.** The Hisaab tab "Is hafte" (pichhle 7 din) is a rolling 7 days ending today, and the sample week is seeded for the five days before today, so the numbers below are the same on every weekday. Verified with the real engine for all 7 weekdays (`test/web/hisaab-week.test.ts`).
2. Use Android Chrome (the app's mic needs Chrome speech) on the contractor phone. Open the **https live site** https://abhi-0404.github.io/munshi-thekedar/ . Do NOT open `http://<laptop-ip>:8080` on the phone: Chrome blocks the mic on an insecure http origin (the app then says "Mic sirf https ya localhost par chalta hai"). If you must use the laptop's server, run `adb reverse tcp:8080 tcp:8080` and open `http://localhost:8080` on the phone, which counts as secure. Allow the microphone when asked.
3. Open the **Crew** tab, scroll down and tap **Reset sample week** twice (the first tap asks "Sab badal jayega. Pakka?"; it says "Sample hafta wapas aa gaya" when done). Do this before every take, so today has no entries.
4. The header must show the chips **Chrome speech** and **Sarvam: key not set**. Leave the Sarvam key unset for the video.
5. Second phone: WhatsApp open. The sample crew has no phone numbers on purpose (made-up numbers could belong to real people), so "WhatsApp payslip" opens WhatsApp's contact chooser. For the video, either pick the second phone's contact there, or edit the Ramesh Kumar row in the **Crew** tab and set "WhatsApp number" to the second phone's real number (10 digits, 91 is added and spaces or a leading 0 are cleaned for you).
6. Screen recorder on the contractor phone (Android built-in recorder, with the device audio and the mic both on). Film the second phone with a third camera or screen-record it too, then cut it in.
7. Noise: record on a real site or near one, with real background noise, but not so loud that Chrome returns "Kuch sunai nahi diya". Do a test line first. Keep the phone close, 20 to 30 cm.
8. Close other apps. Turn on Do Not Disturb. Charge above 50%.
9. Dictation part needs Wispr Flow installed on the phone or laptop. If the contractor phone does not have it, do that 15-second shot on a laptop browser with Wispr Flow, same app.

## 1. Shot list

Screen words in quotes are real labels from the app. "App says" lines are the Hindi read-back; the browser voice speaks them and they also show on screen. The voice says the same facts in a more conversational way ("राजू छुट्टी पर", "डेढ़ हज़ार", "तो अब देना है, तीन हज़ार पचास रुपये"). The most natural voice is in Microsoft Edge on a laptop (Swara or Madhur Natural, picked automatically); test that its mic works before filming there. On a laptop the speaking panel stands still on the right and the crew fills the left; the speaker button in the header (only where there is more than one Hindi voice, as in Edge) switches the voice. Pick light or dark once with the moon/sun button and keep it for the whole video. On a phone the header chips read "Chrome speech", "Sarvam: key not set" and "This phone only" on the live site.

| Time | Shot | Say or do (exact) | On screen |
|---|---|---|---|
| 0:00 to 0:08 | Cold open, a paper diary on a hand. Screen label: "Dramatisation, sample crew" | Worker: "Saheb, maine chhe din kiye the." Santosh: "Diary mein paanch likha hai." | Diary page, no app yet |
| 0:08 to 0:13 | App opens. 5 seconds only, header status visible; move straight to the mic | Voiceover: "Santosh already says the day out loud. Now he says it to Munshi." | Title "Munshi", tagline "Bolo din, saaf hisaab", status "Chrome speech", "Sarvam: key not set". Tabs "Aaj", "Hisaab", "Crew" |
| 0:13 to 0:28 | Tap the big mic ("Mic chalu karo, bolkar hazri lagao"). Status reads "Sun raha hoon..." | Santosh: "Aaj sab aaye, bas Raju chhutti pe hai, Suresh aadha din... nahi nahi, Suresh poora din." Tap the mic again to stop if it does not stop by itself | Words appear under the status line as you speak |
| 0:28 to 0:45 | Cards fill in. Hold 3 seconds so judges see them | App says: "आज सत्रह लोग पूरा दिन, राजू छुट्टी। सही है?" Santosh: "Haan." (or tap "Haan, save") | 17 present cards, Raju shown absent, Suresh corrected to full day. Button "Haan, save". Then "Save ho gaya". Tap "Theek hai" |
| 0:45 to 1:20 | Wispr Flow dictation and the name question, in one take | Tap the box, dictate with Wispr Flow: "Ramesh ko dedh hazaar advance diya." Tap the send arrow. App says: "दो रमेश हैं। रमेश यादव या रमेश कुमार?" Santosh: "Kumar wala." (or tap "Ramesh Kumar"). App says: "रमेश कुमार, एक हज़ार पाँच सौ एडवांस। सही है?" Santosh: "Haan." If Flow changes the text, show what it returned | Box labelled "Ya yahan likhein". Two choice buttons "Ramesh Yadav" and "Ramesh Kumar" with role and rate. Then the read-back and "Save ho gaya". Voiceover: "It asks which Ramesh instead of guessing." |
| 1:20 to 1:45 | Payday hisaab | Santosh: "Ramesh Kumar ka hafte ka hisaab." The app jumps to the "Hisaab" tab and speaks the total | Numbers (same on any weekday): App says: "साढ़े छह दिन, सात सौ रोज़, चार हज़ार पाँच सौ पचास। एडवांस एक हज़ार पाँच सौ कटा। देना है तीन हज़ार पचास।" Screen rows: "Din" 6.5, "Roz" Rs 700, "Kul kamai" Rs 4,550, "Advance kata" Rs 1,500, then "Dena hai" Rs 3,050. Buttons: "Bolkar sunao", "WhatsApp payslip", "Copy" |
| 1:45 to 2:02 | WhatsApp payslip | Tap "WhatsApp payslip" (pick the second phone, or use the number set in Crew). Cut to the second phone: message arrives. Worker: "Haan saheb, hisaab saaf hai." | Payslip starts "Munshi hisaab", lists each day and each advance with its date and quoted spoken line (and "Kul din: 6.5"), ends "Dena hai: Rs 3,050" and "Munshi se bheja gaya" |
| 2:02 to 2:20 | Proof | Voiceover: "1560 automated tests. About 90 percent on typed lines of the kinds it supports. Real speech: [measured number, or 'not measured yet']. No keys needed: docker compose up." | Terminal: `docker compose up` with no `.env`, health check green, then `pnpm test` ending "Tests 1515 passed". Show the accuracy table in `docs/ACCURACY.md` for 3 seconds |
| 2:20 to 2:35 | Business | Voiceover: "Free up to 10 workers, Rs 99 a month for Pro. Every payslip a worker receives can introduce Munshi to the next contractor." | Deck slide 9 or 10 for the table, plain text |
| 2:35 to 2:40 | End card | Voiceover: "Munshi. Bolo din, saaf hisaab." | Black card: tagline, "Team Billionaire. Code by Abhishek Kumar", `github.com/abhi-0404/munshi-thekedar` |

Total 2:40. If a take runs long, drop the business shot to one sentence. If Wispr Flow does not work on your phone, speak the 0:45 line with the mic instead and do not mention Flow. Do not cut the name question, it is the best proof that the app asks instead of guessing.

## 2. Numbers on screen (what to expect)

- "Is hafte" is the last 7 days including today, whatever the weekday.
- Sample week for Ramesh Kumar (Rs 700 a day): 5.5 days over the five days before today, Rs 3,850 earned.
- After you save the "sab aaye" line, Ramesh Kumar gets one more day today: 6.5 days, Rs 4,550 earned, Rs 1,500 advance, **Dena hai Rs 3,050** (engine output above).
- If you say the Hisaab line before saving today's attendance, you get 5.5 days, Rs 3,850, advance Rs 1,500, Dena hai Rs 2,350. Either is correct. Say what the screen says.

## 3. Recording tips

- Android Chrome, microphone allowed for the site, opened on the https live site (not a plain http laptop address). Speech recognition is Chrome's hi-IN. Speak at normal speed with short pauses. Say numbers as words ("dedh hazaar", not "1500"), as in the script.
- When a line is misheard, say "Nahi" or tap "Nahi" and say it again. Keep that in if it happens: it shows the haan gate working. Do not keep more than one retry per take.
- The name question can be answered by voice ("Kumar wala") or by tapping the "Ramesh Kumar" button. Voice is better on camera.
- Record each shot twice, in the same session, so the mic permission, the date and the reset state do not change between shots.
- Keep the app at the "Aaj" tab for steps 3 to 6. It jumps to "Hisaab" by itself on a hisaab line.
- The video is judged by ear as well as by eye: speak your own lines loud and clear, and the app's Hindi voice will come through the phone speaker. If the app voice is too quiet on the recording, raise the media volume to maximum.
- Keep voiceover in plain Hindi-English mix, short sentences, no jargon. No music over speech.
- Subtitles: add English subtitles for the Hinglish lines. Judges may not follow all of it.
- Do not show or claim real customers. Say "sample crew" at least once. The 18 workers and their rates are illustrative.
- Export 1080p, check the length is under 3:00, then upload as public or unlisted and test the link logged out.

## 4. Fallback if live speech misbehaves

Chrome speech can be flaky with noise, Bluetooth headsets or a first-time permission prompt. Type or paste the same line into the box and tap the send arrow: it runs through the same engine, with the same cards, read-back and "haan". The underlined example under the mic line runs "Aaj sab aaye, bas Raju chhutti pe hai" with one tap.

If a line is not enough the app says what it needs ("राजू का क्या लिखूँ?", "कितने रुपये?") and the next words complete it. Keep one such moment in if it happens: it shows the app asking instead of guessing.

Be upfront in the voiceover if you type: "Mic is noisy here, so I am typing. It is the same pipeline." Never pass typed input off as live speech.

## 5. Voiceover lines in one place

1. "Santosh already says the day out loud. Now he says it to Munshi."
2. (Only if Flow worked on camera) "The same engine reads the phone mic and the text box."
3. "It asked which Ramesh instead of guessing. Nothing is saved until I say haan."
4. "The payslip quotes what was said each day, so both can check it."
5. "1560 automated tests. About 90 percent on typed lines of the kinds it supports. Real speech: [measured number, or 'not measured yet']. No keys needed: docker compose up."
6. "Free up to 10 workers, Rs 99 a month for Pro. Every payslip a worker receives can introduce Munshi to the next contractor."
7. "Munshi. Bolo din, saaf hisaab."

## 6. Checklist before upload

- [ ] Under 2:50, English subtitles, label "Dramatisation, sample crew" on the opening, and the first 10 seconds show the problem (diary, the Saturday argument).
- [ ] Chip "Sarvam: key not set" is visible at least once.
- [ ] The name question and the haan gate are both shown.
- [ ] The WhatsApp payslip is shown arriving on a second phone.
- [ ] Test count and accuracy lines match the deck (1560 tests, 594 corpus, about 90% on first runs, real speech not yet measured). If you measure real-speech accuracy before recording, update both.
- [ ] No claim of real customers, no paid users, no AI credits in the description. Credit: Team Billionaire, code by Abhishek Kumar.
- [ ] Link opens while logged out. Keep it public until 2 Dec.
