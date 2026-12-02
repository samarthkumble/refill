# Refill simulation

A two-dentist clinic, 30 days, 20 random seeds; numbers are per clinic-month (mean over seeds).
Each policy gets the same days, cancellations, waitlist and patient decisions, and uses Refill's real matcher.
**This is a simulation. Patient behaviour is assumed, not measured** — see the assumptions and the sensitivity table.

| Policy | Freed slots refilled | Slots | Revenue kept | Median time to refill | Front-desk time | WhatsApp messages |
|---|---|---|---|---|---|---|
| Leave it empty | 0% | 0 of 153 | ₹0 | - | 0 min | 0 |
| Receptionist phones the waitlist | 38% | 57 of 153 | ₹90,355 | 3.9 h | 628 min | 0 |
| Refill | 40% | 61 of 153 | ₹98,440 | 22 min | 0 min | 585 |

## Sensitivity (refilled share)

| Accept rate | Reply rate | Receptionist | Refill | Extra revenue with Refill / month |
|---|---|---|---|---|
| 0.35 | 0.6 | 29% | 32% | ₹8,560 |
| 0.35 | 0.85 | 33% | 36% | ₹9,860 |
| 0.55 | 0.6 | 34% | 37% | ₹8,915 |
| 0.55 | 0.85 | 38% | 40% | ₹8,085 |
| 0.75 | 0.6 | 37% | 40% | ₹8,470 |
| 0.75 | 0.85 | 40% | 42% | ₹7,640 |

## Assumptions

```json
{
  "days": 30,
  "seeds": 20,
  "dentists": 2,
  "open": 540,
  "close": 1200,
  "utilisation": 0.78,
  "cancelRate": 0.12,
  "cancelLeadHours": [
    2,
    48
  ],
  "noShowRate": 0.06,
  "waitlistStart": 12,
  "waitlistPerDay": 2.5,
  "waitlistMaxDays": 21,
  "replyRate": 0.85,
  "replyMedianMin": 9,
  "acceptRate": 0.55,
  "pickupRate": 0.5,
  "callMin": 3,
  "deskDelayMeanMin": 30,
  "deskMaxCalls": 8,
  "waveSize": 3,
  "holdMin": 10,
  "maxWaves": 3,
  "quietFrom": 1260,
  "quietTo": 480,
  "sleepFrom": 1320,
  "wakeAt": 420
}
```

Not modelled: the cascade (a patient who moves up frees a later slot, which Refill also refills), patients on several waitlists, and receptionist calls outside working hours.
