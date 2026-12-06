# Add or update a customer's GSTIN (Tax ID)
<!-- highlight: Tax; page: Customer -->

ERPNext stores a customer's GSTIN in the field **Tax ID**. It prints on every invoice and is used in GST returns.

## Steps
1. Open the customer: **Selling** > **Customer**, then click the customer's name.
2. Click the **Tax** tab at the top of the form.
3. In **Tax ID**, type the 15-character GSTIN, for example 08ABCPS9123L1Z8.
4. Click **Save**. A message **Saved** confirms it.

## Check the GSTIN before saving
- A GSTIN has 15 characters: 2-digit state code, 10-character PAN, entity number, the letter Z, and a check character worked out from the first 14. If one character is wrong, the check character no longer matches.
- The first two digits are the state: Gujarat 24, Maharashtra 27, Delhi 07, Rajasthan 08, Karnataka 29, Tamil Nadu 33.
- Invoices already submitted keep the old GSTIN. Only new invoices use the new one.
