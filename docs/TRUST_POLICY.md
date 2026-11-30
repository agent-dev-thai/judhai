# Trust policy: why `.go.th` is trusted by suffix

Read on 2026-11-24. The rule itself is in [`spec/06-index-and-trust.md`](spec/06-index-and-trust.md#trust-policy) and in code at `packages/core/src/bkk_core/trust.py`.

## Source

THNIC Foundation, ".th & .ไทย Domain Name Registration Policy", revised March 2567 B.E. (2024), announced 2024-06-01, effective 2024-07-01. <https://thnic.or.th/doc/thPolicy-EN-MAR2024.pdf>

## What it says

Section 5.3.2, "Eligible Domain Name Holders":

| Category | Eligible holders (quoted) |
| --- | --- |
| `.go.th`, `.รัฐบาล.ไทย` | "Government agencies that encompass domain names of their sub-units, activities, and projects under the jurisdiction of government agencies are referred to in reference to the Cabinet Resolution dated December 17, 2002 (B.E. 2545) or other relevant laws." |
| `.or.th` | "1) Legal entities or organizations established or registered with government agencies as non-profit entities 2) Government agencies, including public organizations, independent agencies, judicial agencies, professional regulatory organizations, etc. …" |
| `.co.th` | "1) Private sector operators, social enterprises, or state enterprises, or other similar entities registered with the relevant government agency …" |
| `.mi.th` | Government agencies in the structure of the Royal Thai Armed Forces, certified by the Directorate of Joint Communications. |

Section 8.3: "the Registrar has the sole authority and discretion to examine domain name registration requests … reject domain name registration, or revoke registered domain names".

Sections 16 and 17 let the Registrar suspend or revoke a name for false registration information, and for use in spam, phishing or malware.

## What follows for this project

1. **`.go.th` is limited to government agencies and their sub-units and projects**, and the registry examines requests. Trusting the suffix in code (tier T1) is reasonable.
2. **`.go.th` does not cover all of government.** The policy places public organisations, independent agencies and judicial agencies under `.or.th`, and state enterprises under `.co.th`. Both of those categories are also open to non-government holders, so they cannot be trusted by suffix. This is why tier T2 exists: such a site is accepted only with evidence on a `.go.th` page, re-checked by code.
3. **`.mi.th` is government (armed forces) but is not in tier T1.** It is out of scope for a public-services index. Add it only if a real question needs it.
4. **Suffix trust is about who holds the name, not what is on the page.** A compromised government site can still serve spam; the page classifier handles that.
5. **Who runs a site is shown, not hidden (decision 18, 2026-11-28).** Each domain carries a source type: Thai government, Thai public body, foreign government, or private provider. Foreign governments come in through the same evidence rule as T2 or a short reviewed list (each entry says why the host is that government's, and the crawl stays inside its visa pages); private providers only with a person's approval. See [spec 06 § Source types](spec/06-index-and-trust.md#source-types).

## Not verified

- The Cabinet Resolution of 2002-12-17 that the policy refers to was not read.
- The policy does not list the documents a `.go.th` applicant must supply. THNIC's separate registration procedure was not read.
- This note is an engineering rationale, not a legal opinion.
