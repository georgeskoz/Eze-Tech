/**
 * The public pages Apple and Google need links to: privacy, terms and support, in English and Quebec French.
 * Plain text with a tiny markup: "## " heading, "- " list item, **bold**, blank line between paragraphs.
 * {company}, {address}, {privacy_officer} and {email} are filled from the admin settings.
 * When the meaning of a document changes, publish it as a new version in legal_documents so people accept it again.
 */
export type PageName = 'privacy' | 'terms-customers' | 'terms-technicians' | 'support';
export type PageLang = 'en' | 'fr';
export interface PageText { title: string; body: string }

export const LAST_UPDATED: Record<PageLang, string> = { en: 'December 26, 2026', fr: '26 décembre 2026' };

export const PAGES: Record<PageName, Record<PageLang, PageText>> = {
  privacy: {
    en: {
      title: 'Privacy Policy',
      body: `This policy explains what the Eze-Tech app (for customers), the Eze-Tech Pro app (for technicians) and our admin tools do with personal information.

## 1. Who is responsible
{company}{address}. Person in charge of protecting personal information: {privacy_officer}. Write to {email}.

## 2. What we collect
- **Account:** your name, phone number, email address, language and home or business address. For a business account: the business name, billing email, tax numbers and contact people.
- **Location:** customers' location while the app is open, to show the city, prices and technicians nearby. Customers can type an address instead. Technicians' location while the app is open and they are online, to send them nearby jobs and show their arrival time.
- **Jobs:** the service requested, your description of the problem, the address of the visit, chat messages, status history, reports, ratings and reviews.
- **Payments:** Stripe collects and keeps card and bank details. We receive only limited information, such as the payment status and an identifier for the card. We never see full card or bank numbers.
- **Technician profile and documents:** photo, skills, experience, address, sales tax numbers, government ID, police background check and any other document the technician chooses to add.
- **Device:** a device identifier (stored as a one-way code that can't be turned back into the original) and a notification token.

We do not use advertising or tracking tools, and we do not follow you across other apps or websites.

## 3. Why we use it
We use it to provide services and prices, match customers with technicians, hold and charge payments, pay technicians, issue invoices, check technicians before they work with customers, send notifications about your jobs, answer your questions, prevent fraud and repeat abuse, and meet our legal and tax duties.

## 4. The AI helper
The AI helper is optional. If you use it, the description you type, the city you are in, your language and the list of available services are sent to our AI provider, Google (Gemini) or Anthropic (Claude), to suggest simple fixes and the right service. We do not send your name, phone number, email or address, so please don't type them. The app names the provider and asks your permission before anything is sent. You can withdraw that permission at any time in the helper, and you can book a technician without it.

## 5. Who sees your information
- **Customers and technicians on the same job:** the technician sees the customer's first name, the problem, the visit address and the chat. The customer sees the technician's name, photo, skills, rating, reviews, and distance while the technician is on the way.
- **Companies that work for us:** Supabase (database, sign-in and files), Render and Vercel (servers), Stripe (payments and payouts), Twilio (sign-in codes by text), Expo, Apple and Google (app updates and notifications), and Google or Anthropic (AI helper). They may use the information only to provide their service to us, and must protect it to the same standard as this policy.
- **Authorities:** when the law requires it, or to protect someone's safety.

We do **not** sell personal information or share it for advertising.

## 6. Where it is kept
Our database and servers are in the United States, so information about people in Canada is stored and processed outside their province and country. It is then subject to the laws that apply there.

## 7. How long we keep it
We keep your account information while your account is open. When you delete your account, your name, phone number, email, saved addresses, profile and documents are erased. We keep records of past jobs, invoices and payments, without your name on the account, for as long as tax law requires (generally six years after the end of the tax year in Canada). For an account banned for abuse, we also keep one-way codes that help us recognize a new account opened by the same person.

## 8. Your choices and rights
- **Delete your account:** in the app, open My account (Eze-Tech) or My profile (Eze-Tech Pro) and tap "Delete my account".
- **Withdraw permission:** turn off location or notifications in your phone's settings, and turn off the AI helper in the app.
- **See, correct or receive a copy of your information:** write to {email}. We answer within 30 days.

You can also complain to the Office of the Privacy Commissioner of Canada, the Commission d'accès à l'information du Québec, or the privacy regulator where you live.

## 9. Security
Information is encrypted while it travels. Each person can reach only their own information, and technicians' documents are in private storage open only to the technician and our review team. If an incident creates a risk of serious harm, we will tell you and the authorities as the law requires.

## 10. Children
Eze-Tech is not for people under 18.

## 11. Changes
If we make an important change, we will ask you in the app to accept the new version.`,
    },
    fr: {
      title: 'Politique de confidentialité',
      body: `Cette politique explique ce que l'application Eze-Tech (pour les clients), l'application Eze-Tech Pro (pour les techniciens) et nos outils d'administration font des renseignements personnels.

## 1. Qui est responsable
{company}{address}. Personne responsable de la protection des renseignements personnels : {privacy_officer}. Écrivez à {email}.

## 2. Ce que nous recueillons
- **Compte :** votre nom, votre numéro de téléphone, votre courriel, votre langue et l'adresse de votre domicile ou de votre entreprise. Pour un compte d'entreprise : le nom de l'entreprise, le courriel de facturation, les numéros de taxes et les personnes-ressources.
- **Position :** la position des clients pendant que l'application est ouverte, pour afficher la ville, les prix et les techniciens à proximité. Les clients peuvent plutôt taper une adresse. La position des techniciens pendant que l'application est ouverte et qu'ils sont en ligne, pour leur envoyer des travaux à proximité et indiquer leur heure d'arrivée.
- **Travaux :** le service demandé, votre description du problème, l'adresse de la visite, les messages, l'historique, les signalements, les notes et les avis.
- **Paiements :** Stripe recueille et conserve les données de carte et de banque. Nous recevons seulement des renseignements limités, comme l'état du paiement et un identifiant de la carte. Nous ne voyons jamais les numéros complets de carte ou de compte.
- **Profil et documents du technicien :** photo, compétences, expérience, adresse, numéros de taxes, pièce d'identité, vérification d'antécédents policiers et tout autre document que le technicien choisit d'ajouter.
- **Appareil :** un identifiant d'appareil (conservé sous forme de code à sens unique, impossible à reconvertir) et un jeton de notification.

Nous n'utilisons aucun outil de publicité ou de pistage et nous ne vous suivons pas dans d'autres applications ou sites Web.

## 3. Pourquoi nous les utilisons
Nous les utilisons pour offrir les services et les prix, jumeler clients et techniciens, réserver et débiter les paiements, payer les techniciens, produire les factures, vérifier les techniciens avant qu'ils travaillent avec des clients, envoyer des notifications sur vos travaux, répondre à vos questions, prévenir la fraude et les abus répétés, et respecter nos obligations légales et fiscales.

## 4. L'assistant IA
L'assistant IA est facultatif. Si vous l'utilisez, la description que vous tapez, la ville où vous êtes, votre langue et la liste des services offerts sont envoyées à notre fournisseur d'IA, Google (Gemini) ou Anthropic (Claude), pour suggérer des solutions simples et le bon service. Nous n'envoyons pas votre nom, votre numéro de téléphone, votre courriel ni votre adresse; évitez donc de les taper. L'application nomme le fournisseur et demande votre permission avant tout envoi. Vous pouvez retirer cette permission en tout temps dans l'assistant, et réserver un technicien sans l'utiliser.

## 5. Qui voit vos renseignements
- **Le client et le technicien d'un même travail :** le technicien voit le prénom du client, le problème, l'adresse de la visite et les messages. Le client voit le nom, la photo, les compétences, la note et les avis du technicien, ainsi que sa distance pendant qu'il est en route.
- **Les entreprises qui travaillent pour nous :** Supabase (base de données, connexion et fichiers), Render et Vercel (serveurs), Stripe (paiements et versements), Twilio (codes de connexion par texto), Expo, Apple et Google (mises à jour et notifications), et Google ou Anthropic (assistant IA). Elles peuvent utiliser les renseignements seulement pour nous fournir leur service et doivent les protéger aussi bien que le prévoit cette politique.
- **Les autorités :** lorsque la loi l'exige ou pour protéger la sécurité d'une personne.

Nous ne **vendons pas** les renseignements personnels et ne les partageons pas à des fins publicitaires.

## 6. Où ils sont conservés
Notre base de données et nos serveurs sont aux États-Unis. Les renseignements des personnes au Canada sont donc conservés et traités à l'extérieur de leur province et de leur pays, et sont assujettis aux lois qui s'appliquent à cet endroit.

## 7. Combien de temps nous les gardons
Nous gardons les renseignements de votre compte tant qu'il est ouvert. Lorsque vous supprimez votre compte, votre nom, votre numéro de téléphone, votre courriel, vos adresses enregistrées, votre profil et vos documents sont effacés. Nous gardons les dossiers des travaux, factures et paiements passés, sans votre nom au compte, aussi longtemps que la loi fiscale l'exige (généralement six ans après la fin de l'année d'imposition au Canada). Pour un compte banni en raison d'abus, nous gardons aussi des codes à sens unique qui aident à reconnaître un nouveau compte ouvert par la même personne.

## 8. Vos choix et vos droits
- **Supprimer votre compte :** dans l'application, ouvrez Mon compte (Eze-Tech) ou Mon profil (Eze-Tech Pro) et touchez « Supprimer mon compte ».
- **Retirer une permission :** désactivez la position ou les notifications dans les réglages de votre téléphone, et l'assistant IA dans l'application.
- **Consulter, corriger ou recevoir une copie de vos renseignements :** écrivez à {email}. Nous répondons dans les 30 jours.

Vous pouvez aussi porter plainte à la Commission d'accès à l'information du Québec, au Commissariat à la protection de la vie privée du Canada ou à l'autorité de votre lieu de résidence.

## 9. Sécurité
Les renseignements sont chiffrés pendant leur transmission. Chaque personne a accès seulement à ses propres renseignements, et les documents des techniciens sont dans un espace privé accessible seulement au technicien et à notre équipe de vérification. Si un incident présente un risque de préjudice sérieux, nous vous aviserons, ainsi que les autorités, comme la loi l'exige.

## 10. Enfants
Eze-Tech ne s'adresse pas aux personnes de moins de 18 ans.

## 11. Modifications
Si nous apportons un changement important, nous vous demanderons d'accepter la nouvelle version dans l'application.`,
    },
  },
  'terms-customers': {
    en: {
      title: 'Terms of Service for Customers',
      body: `## 1. Who we are
Eze-Tech is operated by {company}{address} ("Eze-Tech", "we"). The app connects you with independent technicians who provide technology support.

## 2. Accepting these terms
By creating an account or requesting a service, you agree to these terms and to our Privacy Policy. You must be at least 18. If you use Eze-Tech for a business, you confirm that you are allowed to act for it.

## 3. Our role
Eze-Tech runs the app, sets the prices, collects payment and issues your invoice. Technicians are independent contractors, not our employees.

## 4. Requesting a service
- Choose a service, on site or by remote support, then pick a technician from the list or let us match you.
- Describe the problem accurately and give the technician safe access to the device or place.
- For remote support, you decide what the technician can reach, and you can end the session at any time.

## 5. Prices and payment
- Each service has a **flat price** shown before you request it. Sales tax is added and shown separately.
- Parts are not included unless the service says so.
- We place a hold on your card when you send the request. You are charged only when you confirm that the job is done.
- **Payment is by card in the app only.** Never pay a technician in cash or outside the app.
- You receive an invoice in the app for every completed job.

## 6. Cancelling
You can cancel in the app before the work starts. The hold on your card is then released and you are not charged. If no technician is available, you are not charged either.

## 7. If something goes wrong
You can report a problem from the job in the app for 14 days after it ends. We review each report and may arrange a full or partial refund. Your legal rights as a consumer always apply, including those under Quebec's Consumer Protection Act; nothing in these terms limits them.

## 8. Your data and devices
**Back up your data before any service.** Repairs and installations can cause data loss. Don't ask a technician to get around security, licences or ownership protections on a device or account that isn't yours.

## 9. Respect in chat and in person
Harassment, threats, hate, sexual content, scams and discrimination are not tolerated in the chat, in reviews or during a visit. You can report or block a person from the chat. We review reports within 24 hours, and may remove content and close the account of anyone who breaks this rule.

## 10. Reviews
Reviews must be honest and must not contain personal information or abusive content. We may remove those that do.

## 11. Changes
If we make an important change, we will ask you in the app to accept the new version.

## 12. Contact
Write to {email}.`,
    },
    fr: {
      title: "Conditions d'utilisation pour les clients",
      body: `## 1. Qui nous sommes
Eze-Tech est exploitée par {company}{address} (« Eze-Tech », « nous »). L'application vous met en contact avec des techniciens indépendants qui offrent du soutien technologique.

## 2. Acceptation
En créant un compte ou en demandant un service, vous acceptez ces conditions et notre Politique de confidentialité. Vous devez avoir au moins 18 ans. Si vous utilisez Eze-Tech pour une entreprise, vous confirmez que vous êtes autorisé à agir en son nom.

## 3. Notre rôle
Eze-Tech exploite l'application, fixe les prix, perçoit le paiement et produit votre facture. Les techniciens sont des entrepreneurs indépendants et non nos employés.

## 4. Demander un service
- Choisissez un service, sur place ou à distance, puis un technicien dans la liste, ou laissez-nous vous jumeler.
- Décrivez le problème avec exactitude et donnez au technicien un accès sécuritaire à l'appareil ou au lieu.
- Pour le soutien à distance, vous décidez de ce à quoi le technicien a accès et vous pouvez mettre fin à la séance en tout temps.

## 5. Prix et paiement
- Chaque service a un **prix fixe** affiché avant votre demande. Les taxes de vente sont ajoutées et affichées séparément.
- Les pièces ne sont pas incluses, sauf si le service l'indique.
- Nous réservons le montant sur votre carte à l'envoi de la demande. Vous êtes débité seulement lorsque vous confirmez que le travail est terminé.
- **Le paiement se fait par carte dans l'application seulement.** Ne payez jamais un technicien en argent comptant ou hors de l'application.
- Vous recevez une facture dans l'application pour chaque travail terminé.

## 6. Annulation
Vous pouvez annuler dans l'application avant le début du travail. Le montant réservé est alors libéré et rien n'est débité. Si aucun technicien n'est disponible, rien n'est débité non plus.

## 7. En cas de problème
Vous pouvez signaler un problème à partir du travail dans l'application pendant 14 jours après sa fin. Nous examinons chaque signalement et pouvons accorder un remboursement complet ou partiel. Vos droits de consommateur s'appliquent toujours, y compris ceux prévus par la Loi sur la protection du consommateur du Québec; rien dans ces conditions ne les limite.

## 8. Vos données et vos appareils
**Sauvegardez vos données avant tout service.** Les réparations et les installations peuvent entraîner une perte de données. Ne demandez pas à un technicien de contourner la sécurité, les licences ou les protections de propriété d'un appareil ou d'un compte qui n'est pas à vous.

## 9. Respect dans les messages et en personne
Le harcèlement, les menaces, la haine, le contenu sexuel, les arnaques et la discrimination ne sont pas tolérés dans les messages, dans les avis ou pendant une visite. Vous pouvez signaler ou bloquer une personne à partir des messages. Nous examinons les signalements dans les 24 heures et pouvons retirer le contenu et fermer le compte de toute personne qui enfreint cette règle.

## 10. Avis
Les avis doivent être honnêtes et ne contenir ni renseignements personnels ni propos abusifs. Nous pouvons retirer ceux qui en contiennent.

## 11. Modifications
Si nous apportons un changement important, nous vous demanderons d'accepter la nouvelle version dans l'application.

## 12. Nous joindre
Écrivez à {email}.`,
    },
  },
  'terms-technicians': {
    en: {
      title: 'Technician Services Agreement',
      body: `## 1. Parties
This agreement is between {company}{address} ("Eze-Tech") and you, the technician.

## 2. Independent contractor
You are an independent business, not an employee, agent or partner of Eze-Tech. You decide when to go online, which requests to accept and how to do the work. You supply your own tools and transportation.

## 3. Who can join
You must be at least 18 and legally allowed to work where you offer services. We review your photo, government ID and police background check before you can go online. Keep your profile and documents accurate and up to date.

## 4. Requests
- When you are online, a request rings for about 30 seconds. If you don't accept, it goes to another technician.
- After accepting, you have a short time to read the job and message the customer. You can hand the job back during that time without it counting against you.
- Accept only jobs you are qualified to do.

## 5. Prices and earnings
- Eze-Tech sets a flat price for each service. Don't charge the customer anything extra outside the app.
- **You keep 70% of the pre-tax price of each completed job.** Eze-Tech keeps 30% as its platform fee. A refund to the customer reduces your share in the same proportion.
- Customers pay by card in the app. **Never accept cash** or any payment outside the app.
- Payouts go to your bank account through Stripe after the customer confirms the job. Eze-Tech does not keep your bank details.

## 6. Taxes
You are responsible for your own income tax, and for registering for sales tax if the law requires it.

## 7. Working with customers
- Be on time and courteous, and keep the customer informed in the app.
- Ask before doing anything outside the booked service, and recommend a backup before you start.
- In a remote session, open only what the job needs, and never keep access afterwards.
- Customers' information, devices and passwords are confidential. Use them only for the job, and tell us right away about any incident.

## 8. Respect in chat and in person
Harassment, threats, hate, sexual content, scams and discrimination are not tolerated. You can report or block a person from the chat. We review reports within 24 hours, and may remove content and close the account of anyone who breaks this rule.

## 9. Ratings and account closure
Customers rate your work. We may limit or close an account for low quality, safety problems, fraud, cash payments, misuse of customer information or a breach of this agreement. If you disagree, write to {email} and we will review the decision.

## 10. Changes and ending
If we make an important change, we will ask you in the app to accept the new version. Either of us may end this agreement at any time. Earnings for completed jobs remain payable.

## 11. Contact
Write to {email}.`,
    },
    fr: {
      title: 'Entente de services du technicien',
      body: `## 1. Parties
Cette entente est conclue entre {company}{address} (« Eze-Tech ») et vous, le technicien.

## 2. Entrepreneur indépendant
Vous êtes une entreprise indépendante, et non un employé, un mandataire ou un associé d'Eze-Tech. Vous décidez quand être en ligne, quelles demandes accepter et comment faire le travail. Vous fournissez vos outils et votre transport.

## 3. Qui peut s'inscrire
Vous devez avoir au moins 18 ans et avoir le droit de travailler là où vous offrez vos services. Nous vérifions votre photo, votre pièce d'identité et votre vérification d'antécédents policiers avant que vous puissiez être en ligne. Gardez votre profil et vos documents exacts et à jour.

## 4. Demandes
- Lorsque vous êtes en ligne, une demande sonne pendant environ 30 secondes. Si vous ne l'acceptez pas, elle va à un autre technicien.
- Après avoir accepté, vous disposez d'un court délai pour lire le travail et écrire au client. Vous pouvez redonner le travail pendant ce délai sans que cela compte contre vous.
- Acceptez seulement les travaux pour lesquels vous êtes qualifié.

## 5. Prix et revenus
- Eze-Tech fixe un prix pour chaque service. Ne demandez rien de plus au client hors de l'application.
- **Vous gardez 70 % du prix avant taxes de chaque travail terminé.** Eze-Tech garde 30 % à titre de frais de plateforme. Un remboursement au client réduit votre part dans la même proportion.
- Les clients paient par carte dans l'application. **N'acceptez jamais d'argent comptant** ni aucun paiement hors de l'application.
- Les versements vont à votre compte bancaire par Stripe après la confirmation du client. Eze-Tech ne conserve pas vos données bancaires.

## 6. Impôts et taxes
Vous êtes responsable de vos impôts et de votre inscription aux taxes de vente si la loi l'exige.

## 7. Travailler avec les clients
- Soyez ponctuel et courtois, et tenez le client au courant dans l'application.
- Demandez avant de faire quoi que ce soit hors du service réservé, et recommandez une sauvegarde avant de commencer.
- Pendant une séance à distance, ouvrez seulement ce qui est nécessaire et ne gardez jamais d'accès par la suite.
- Les renseignements, appareils et mots de passe des clients sont confidentiels. Utilisez-les seulement pour le travail et avisez-nous immédiatement de tout incident.

## 8. Respect dans les messages et en personne
Le harcèlement, les menaces, la haine, le contenu sexuel, les arnaques et la discrimination ne sont pas tolérés. Vous pouvez signaler ou bloquer une personne à partir des messages. Nous examinons les signalements dans les 24 heures et pouvons retirer le contenu et fermer le compte de toute personne qui enfreint cette règle.

## 9. Notes et fermeture du compte
Les clients notent votre travail. Nous pouvons limiter ou fermer un compte pour mauvaise qualité, problème de sécurité, fraude, paiement comptant, mauvais usage des renseignements d'un client ou manquement à cette entente. Si vous êtes en désaccord, écrivez à {email} et nous réviserons la décision.

## 10. Modifications et fin
Si nous apportons un changement important, nous vous demanderons d'accepter la nouvelle version dans l'application. Chacun peut mettre fin à cette entente en tout temps. Les revenus des travaux terminés demeurent payables.

## 11. Nous joindre
Écrivez à {email}.`,
    },
  },
  support: {
    en: {
      title: 'Eze-Tech support',
      body: `Questions about a job, a payment or your account? Write to {email}. We answer in English and French.

## A problem with a job
Open the job in the Eze-Tech app and tap "Report a problem". You can do this for 14 days after the job ends.

## Someone was abusive
Open the chat, tap the flag at the top and choose "Report" or "Report and block". We review reports within 24 hours.

## A charge on your card
When you send a request, your bank may show a pending amount. It is a hold, not a charge. You are charged only when you confirm that the job is done, and the hold is released if you cancel.

## Sign-in code not received
Check that the number is a Canadian or US mobile number, then wait 30 seconds and tap "Resend code".

## Delete your account
In Eze-Tech, open My account and tap "Delete my account". In Eze-Tech Pro, open My profile and tap "Delete my account". You can also write to {email} from the email address on your account.

## Become a technician
Install Eze-Tech Pro and create your profile. We review your ID and police background check before you can take jobs.`,
    },
    fr: {
      title: 'Soutien Eze-Tech',
      body: `Une question sur un travail, un paiement ou votre compte? Écrivez à {email}. Nous répondons en français et en anglais.

## Un problème avec un travail
Ouvrez le travail dans l'application Eze-Tech et touchez « Signaler un problème ». Vous pouvez le faire pendant 14 jours après la fin du travail.

## Une personne a été abusive
Ouvrez les messages, touchez le drapeau en haut et choisissez « Signaler » ou « Signaler et bloquer ». Nous examinons les signalements dans les 24 heures.

## Un montant sur votre carte
Lorsque vous envoyez une demande, votre banque peut afficher un montant en attente. C'est une réserve et non un débit. Vous êtes débité seulement lorsque vous confirmez que le travail est terminé, et la réserve est libérée si vous annulez.

## Code de connexion non reçu
Vérifiez que le numéro est un numéro mobile canadien ou américain, attendez 30 secondes, puis touchez « Renvoyer le code ».

## Supprimer votre compte
Dans Eze-Tech, ouvrez Mon compte et touchez « Supprimer mon compte ». Dans Eze-Tech Pro, ouvrez Mon profil et touchez « Supprimer mon compte ». Vous pouvez aussi écrire à {email} à partir du courriel lié à votre compte.

## Devenir technicien
Installez Eze-Tech Pro et créez votre profil. Nous vérifions votre pièce d'identité et vos antécédents policiers avant que vous puissiez accepter des travaux.`,
    },
  },
};
