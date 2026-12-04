---
question: What VPN thing do I need to do before going to China?
asked: 2026-12-04
updated: 2026-12-04
about: china
tldr: "Buy and install Mullvad (main) and Astrill (backup) on the Mac and the Fold before landing, and test both. VPN sites and app stores are blocked inside China. For a call that must not drop, tether the laptop to the roaming eSIM instead."
sources:
  - title: Mullvad pricing
    url: https://mullvad.net/en/pricing
  - title: Mullvad download
    url: https://mullvad.net/en/download
  - title: Astrill
    url: https://www.astrill.com/
  - title: "Airalo help: unfiltered internet access in China, is a VPN required?"
    url: https://www.airalo.com/help/using-managing-esims/ZSEEHBT5HW6F/stay-connected-in-china-your-guide-to-unfiltered-internet-access-is-a-vpn-required/ZDZBNIKI4TFP
  - title: Anthropic supported countries and regions
    url: https://www.anthropic.com/supported-countries
---
**Do it before the Shanghai landing (05:10 UTC+8, Dec 6).** The Istanbul layover still has open internet, so that is the last chance if it isn't done in Brazil.

1. **Mullvad, one month:** €5 (≈ R$ 30), no auto-renew, 14-day refund. Buy at [mullvad.net](https://mullvad.net/en/pricing) and install on the Mac and the phone. The 30 days count from payment.
2. **Astrill, one month:** US$30 (≈ R$ 169), no refunds. Buy at [astrill.com](https://www.astrill.com/), then turn off auto-renew.
3. **Test in Brazil:** each Mullvad anti-censorship mode connects, a one-hour Google Meet call holds, Slack and the corporate OpenVPN work on top, and the phone app connects.
4. **Save the Mac installers and Android APKs offline** and stay logged in to both apps.

**Settings in China:**

- **Mullvad:** US west-coast servers (Los Angeles, San Jose, Seattle). VPN settings › Anti-censorship: QUIC, then LWO, then Shadowsocks on port 443. DAITA and Multihop off. Mullvad says only its US servers get through.
- **Astrill:** StealthVPN, on Supercharged, Japan or Hong Kong servers.

**When you need it:**

- **Airalo Asialink eSIM data:** you should not need it, because the eSIM routes outside China (Airalo's claim, not yet tested on this trip).
- **Hostel and hotel Wi-Fi in China:** you need it on both phone and laptop for Google, WhatsApp, Instagram, Gmail and Meet.
- **Company OpenVPN:** it is only for internal gcloud apps. Run it inside the personal VPN or over the eSIM, never directly on Chinese Wi-Fi.
- **AI tools:** Claude and ChatGPT don't support mainland China or Hong Kong. Using them through a VPN breaks the providers' terms and can get the account suspended.

Why these two (research of Nov 24, 2026): every commercial VPN got less reliable after an April 2026 crackdown. Mullvad had the best Oct 2026 reports on Wi-Fi. Astrill's reports are split, with complaints mostly from iPhone. NordVPN, Proton, Surfshark and ExpressVPN were mostly failing in Oct–Nov, and LetsVPN said in May it left the mainland. Rates: €1 = R$ 6,088 and US$1 = R$ 5,623 (ECB reference rates of Dec 3, 2026).
