---
question: What VPN thing do I need to do before going to China?
asked: 2026-12-04
about: china
tldr: "Buy a commercial VPN with an obfuscation/stealth mode (Astrill or ExpressVPN tested best for China in mid-2026), install it and sign in on both phone and laptop before landing. VPN apps and sites can't be downloaded from inside China. IT asked you to buy one, and it is the fallback for hostel Wi-Fi and the work week (Dec 28–31)."
sources:
  - title: "Top10VPN: best VPNs for China (June 2026 test)"
    url: https://www.top10vpn.com/best-vpn/china/
  - title: "CACM: OpenVPN is open to VPN fingerprinting"
    url: https://cacm.acm.org/research/openvpn-is-open-to-vpn-fingerprinting
  - title: "Airalo help: unfiltered internet access in China, is a VPN required?"
    url: https://www.airalo.com/help/using-managing-esims/ZSEEHBT5HW6F/stay-connected-in-china-your-guide-to-unfiltered-internet-access-is-a-vpn-required/ZDZBNIKI4TFP
  - title: Anthropic supported countries and regions
    url: https://www.anthropic.com/supported-countries
---
**Do it before the Shanghai landing (05:10 UTC+8, Dec 6).** The Istanbul layover still has open internet, so that is the last chance if it isn't done in Brazil.

1. **Buy a commercial VPN with obfuscation.** In a June 2026 China test, Astrill and ExpressVPN were the only two that connected every time. Skip VPNs that only offer plain OpenVPN or WireGuard, because the firewall spots those. IT asked you to buy one, so keep the receipt.
2. **Install it and sign in on the Fold and the laptop.** You can't download the app or reach the VPN's website from inside China.
3. **Test the stealth/obfuscated mode** on both devices, and save the provider's mirror or support links in case the app needs an update in China.
4. **Test the work chain:** phone hotspot, then laptop, then the company OpenVPN. Repeat with the commercial VPN underneath.

**When you need it:**

- **Airalo Asialink eSIM data:** you should not need it, because the eSIM routes outside China (Airalo's claim, not yet tested on this trip). The laptop on the phone's hotspot is covered the same way.
- **Hostel and hotel Wi-Fi in China:** you need it on both phone and laptop for Google, WhatsApp, Instagram, Gmail and Meet.
- **Company OpenVPN:** never run it directly on Chinese Wi-Fi, because the firewall blocks plain OpenVPN. Run it over the eSIM, or over the commercial VPN.
- **AI tools:** Claude and ChatGPT don't support mainland China or Hong Kong. A VPN exiting elsewhere makes them load, but it breaks the providers' terms and can get the account suspended. For a company seat, ask IT first. Gemini works from a Hong Kong IP.
