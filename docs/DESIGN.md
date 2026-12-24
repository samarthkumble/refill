# Refill: design rules

**The object: the clinic's appointment book.** Two ruled columns, one paper strip per visit. The book is the product, not a picture beside it.
Nothing in it moves until everyone has said yes. Then every strip slides at the same moment and a gap opens.

**How it was chosen.** Three directions were compared (the living appointment book, a human switchboard, the receptionist's desk).
The switchboard makes the algorithm the hero and the desk makes the staff the hero; the book makes the outcome the hero.
The direction came out of a session with ChatGPT; the rules below, the type and the build are ours.

## One look must answer three questions (24 Dec, after our own user called the first version messy)

1. **What is this?** One sentence beside the name, on every screen: "Finds a slot for urgent patients when the dental clinic is full".
2. **What is happening?** Four steps across the top, and one headline that names the people: "Arjun can have 12:30 pm if Kavya and Nisha agree to move".
3. **What do I do now?** Exactly one filled button. Whoever has to act carries the words "Your turn".

So there are two places and they never mix: the clinic's screen, and the patients' phones. In the day view a visit that plays no part
is a plain grey block without a name; only the people in the story have names. The step-by-step record is one click away, not on the page.

Who looks at it, and what they came for:
- **Front desk:** who is still to answer, and who was left alone and why.
- **Dentist:** the treatment, the length, the patient's own words, who agreed, and a real yes and a real no.
- **Owner:** what was gained, what moved, what was not cancelled.

We tested this by showing only screenshots to a reader who knew nothing about the project, and fixing what they misread.

## Colour: one job each

| Name | Hex | Its only job |
|---|---|---|
| Porcelain | `#F1F4F5` | the desk under everything |
| Paper | `#FFFFFF` | a visit, a page |
| Ink | `#16222B` | words, and buttons you can press |
| Rule | `#C9D2D8` | the lines of the book |
| Crimson | `#B3282D` | the patient who needs urgent care, until they are booked |
| Cobalt | `#1F4FB5` | what the agent proposes, not yet agreed |
| Ochre | `#8F5400` | waiting for someone's answer |
| Forest | `#13693F` | agreed, or done |

People who are left alone get a **lock and a reason in words**, never a colour. Treatments and people have no colours at all.

## Type

One family in all three scripts: **Anek** Latin, Kannada and Devanagari, drawn by Ek Type in Mumbai, so a Kannada reply looks as cared for as an English one.
Headline 800 at 40 to 76 px, answers 700 at 24 to 34 px, strips 15 px, nothing smaller than 13 px. Times use tabular figures.

## Behaviour

- Answer first: the headline says what is true now, and names the people it depends on.
- Waiting is part of the show: the visits with a note light up one by one while the AI reads them.
- After the move, one switch shows the day before and after.
- The agent's steps are written as what it did and why, each marked AI or Code.
- Reduced motion shows the end state at once.

## Never

Moving a strip before consent. Bots, sparkles or a thinking orb. Purple gradients, glass, emoji, glowing accents on black. Rows of identical rounded cards.
A colour per patient or per treatment. Grey text under 13 px. Technology above the fold. An animation that loops.
