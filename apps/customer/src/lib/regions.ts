/** Countries where Eze-Tech serves customers, with their provinces/states (code, English name, French name). */
export interface Region { code: string; en: string; fr: string }
export interface Country { code: 'CA' | 'US'; en: string; fr: string; regions: Region[]; postal: { en: string; fr: string; example: string; re: RegExp } }

const r = (code: string, en: string, fr = en): Region => ({ code, en, fr });

export const COUNTRIES: Country[] = [
  {
    code: 'CA', en: 'Canada', fr: 'Canada',
    postal: { en: 'Postal code', fr: 'Code postal', example: 'K1A 0B1', re: /^[A-Za-z]\d[A-Za-z] ?\d[A-Za-z]\d$/ },
    regions: [
      r('AB', 'Alberta'), r('BC', 'British Columbia', 'Colombie-Britannique'), r('MB', 'Manitoba'),
      r('NB', 'New Brunswick', 'Nouveau-Brunswick'), r('NL', 'Newfoundland and Labrador', 'Terre-Neuve-et-Labrador'),
      r('NS', 'Nova Scotia', 'Nouvelle-Écosse'), r('NT', 'Northwest Territories', 'Territoires du Nord-Ouest'), r('NU', 'Nunavut'),
      r('ON', 'Ontario'), r('PE', 'Prince Edward Island', 'Île-du-Prince-Édouard'), r('QC', 'Quebec', 'Québec'),
      r('SK', 'Saskatchewan'), r('YT', 'Yukon'),
    ],
  },
  {
    code: 'US', en: 'United States', fr: 'États-Unis',
    postal: { en: 'ZIP code', fr: 'Code ZIP', example: '90210', re: /^\d{5}(-\d{4})?$/ },
    regions: [
      r('AL', 'Alabama'), r('AK', 'Alaska'), r('AZ', 'Arizona'), r('AR', 'Arkansas'), r('CA', 'California', 'Californie'),
      r('CO', 'Colorado'), r('CT', 'Connecticut'), r('DE', 'Delaware'), r('DC', 'District of Columbia', 'District de Columbia'),
      r('FL', 'Florida', 'Floride'), r('GA', 'Georgia', 'Géorgie'), r('HI', 'Hawaii', 'Hawaï'), r('ID', 'Idaho'), r('IL', 'Illinois'),
      r('IN', 'Indiana'), r('IA', 'Iowa'), r('KS', 'Kansas'), r('KY', 'Kentucky'), r('LA', 'Louisiana', 'Louisiane'), r('ME', 'Maine'),
      r('MD', 'Maryland'), r('MA', 'Massachusetts'), r('MI', 'Michigan'), r('MN', 'Minnesota'), r('MS', 'Mississippi'),
      r('MO', 'Missouri'), r('MT', 'Montana'), r('NE', 'Nebraska'), r('NV', 'Nevada'), r('NH', 'New Hampshire'),
      r('NJ', 'New Jersey'), r('NM', 'New Mexico', 'Nouveau-Mexique'), r('NY', 'New York'), r('NC', 'North Carolina', 'Caroline du Nord'),
      r('ND', 'North Dakota', 'Dakota du Nord'), r('OH', 'Ohio'), r('OK', 'Oklahoma'), r('OR', 'Oregon'), r('PA', 'Pennsylvania', 'Pennsylvanie'),
      r('RI', 'Rhode Island'), r('SC', 'South Carolina', 'Caroline du Sud'), r('SD', 'South Dakota', 'Dakota du Sud'),
      r('TN', 'Tennessee'), r('TX', 'Texas'), r('UT', 'Utah'), r('VT', 'Vermont'), r('VA', 'Virginia', 'Virginie'),
      r('WA', 'Washington'), r('WV', 'West Virginia', 'Virginie-Occidentale'), r('WI', 'Wisconsin'), r('WY', 'Wyoming'),
    ],
  },
];
