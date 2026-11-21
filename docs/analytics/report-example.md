# Analysis report (made-up data with planted effects)

Every number below was computed by this run on made-up data. The point is to show each method recovering an effect that was planted on purpose.

| Check | Result | Detail |
|---|---|---|
| Counting open tickets gives a longer time than averaging the solved ones only | recovered | 15% of tickets were still open |
| Billing tickets resolve at about half the rate (planted hazard ratio 0.5) | recovered | found 0.47 |
| Channel was planted with no effect, and none is claimed | recovered | text hazard ratio 1.05, p = 0.33 |
| A slow reply goes with leaving sooner (planted hazard ratio 1.8) | recovered | found 1.72, 95% interval 1.46 to 2.02 |
| Legacy customers' contacts rise by about 0.15 a month against their own level | recovered | found 0.154 |
| Other customers have no trend | recovered | found -0.0015 |
| The naive comparison gets the article wrong (heavy users see it more and contact more) | recovered | naive difference +0.14, planted -0.80 |
| Adjusting for usage recovers the planted effect of -0.8 | recovered | found -0.75 |
| The article's effect survives the refutation tests and may be labelled 'tested for cause' | recovered | {'placebo_treatment_gives_about_zero': True, 'random_common_cause_changes_little': True, 'subset_of_data_changes_little': True} |
| The placebo, which does nothing, is NOT reported as an effect | recovered | found +0.024 |

## 1. Time to resolution

Label: moves together, not proven cause.

- 15% of tickets were still open when the data was taken.
- Averaging only the solved tickets gives 8.0 hours. That leaves out the slow ones.
- Counting open tickets as not finished yet, half of all tickets are solved within 6.7 hours.
- Billing tickets are solved at 0.47 times the rate of others (95% interval 0.43 to 0.52).

## 2. What moves with customers leaving

Label: moves together, not proven cause.

- 729 of 1500 customers left.
- In a month with a slow first reply, the risk of leaving is 1.72 times as high (95% interval 1.46 to 2.02).
- Number of contacts in the month: 0.97 times per extra contact (p = 0.22). Nothing was planted here.

## 3. Is a customer's contact rate rising

Label: moves together, not proven cause.

- Against each customer's own usual level, legacy customers contact support 0.154 more times each month than the month before (95% interval 0.147 to 0.161).
- Other customers: -0.0015 a month, which is no trend.

## 4. Did the new article cause fewer repeat contacts

Label: tested for cause, see notes.

- Plain comparison of those shown and not shown: +0.14 repeat contacts.
- After allowing for how heavily each customer uses the product: -0.75.
- Refutation: with a shuffled, fake treatment the effect is -0.001 (should be about zero); with a random extra cause added it is -0.75; on a random 80% of the data it is -0.76.
- An effect was found and the refutation tests passed. Passing these tests does not prove the causes were drawn correctly; it means the estimate was not easily broken.

## 4. Did the placebo, which does nothing cause fewer repeat contacts

Label: moves together, not proven cause.

- Plain comparison of those shown and not shown: -0.01 repeat contacts.
- After allowing for how heavily each customer uses the product: +0.02.
- Refutation: with a shuffled, fake treatment the effect is -0.017 (should be about zero); with a random extra cause added it is +0.02; on a random 80% of the data it is +0.02.
- No effect is claimed. Passing these tests does not prove the causes were drawn correctly; it means the estimate was not easily broken.
