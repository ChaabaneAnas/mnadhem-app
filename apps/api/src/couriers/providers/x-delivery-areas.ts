/**
 * The governorates and delegations X-Delivery accepts, spelled exactly as it wants them, from
 * https://x-delivery.io/Gouvernorats-Delegations.xlsx (read 2026-12-24). It has no API for them.
 */
export const X_DELIVERY_AREAS: Record<string, string[]> = {
  'Ariana': [
    'Ariana Ville', 'Ennasr', 'Ettadhamen', 'Kalaat Landlous', 'La Soukra', 'Mnihla', 'Raoued', 'Sidi Thabet',
  ],
  'Beja': [
    'Amdoun', 'Beja Nord', 'Beja Sud', 'Goubellat', 'Mejez El Bab', 'Nefza', 'Teboursouk', 'Testour',
    'Thibar',
  ],
  'Ben Arous': [
    'Ben Arous', 'Bou Mhel El Bassatine', 'El Mourouj', 'Ezzahra', 'Fouchana', 'Hammam Chatt', 'Hammam Lif',
    'Megrine', 'Mohamadia', 'Mornag', 'Nouvelle Medina', 'Rades',
  ],
  'Bizerte': [
    'Bizerte Nord', 'Bizerte Sud', 'El Alia', 'Ghar El Melh', 'Ghezala', 'Jarzouna', 'Joumine', 'Mateur',
    'Menzel Bourguiba', 'Menzel Jemil', 'Ras Jebel', 'Sejnane', 'Tinja', 'Utique',
  ],
  'Gabes': [
    'Gabes Ouest', 'El Hamma', 'El Metouia', 'Gabes Medina', 'Gabes Sud', 'Ghannouche', 'Mareth', 'Matmata',
    'Menzel Habib', 'Nouvelle Matmat',
  ],
  'Gafsa': [
    'Gafsa Nord', 'Belkhir', 'El Guettar', 'El Ksar', 'El Mdhilla', 'Gafsa Sud', 'Metlaoui', 'Moulares',
    'Redeyef', 'Sidi Aich', 'Sned',
  ],
  'Jendouba': [
    'Jendouba', 'Ain Draham', 'Balta Bou Aouene', 'Bou Salem', 'Fernana', 'Ghardimaou', 'Jendouba Nord',
    'Oued Mliz', 'Tabarka',
  ],
  'Kairouan': [
    'Kairouan Nord', 'Bou Hajla', 'Chebika', 'Cherarda', 'El Ala', 'Haffouz', 'Hajeb El Ayoun',
    'Kairouan Sud', 'Nasrallah', 'Oueslatia', 'Sbikha',
  ],
  'Kasserine': [
    'Kasserine Nord', 'El Ayoun', 'Feriana', 'Foussana', 'Haidra', 'Hassi El Frid', 'Jediliane',
    'Kasserine Sud', 'Mejel Bel Abbes', 'Sbeitla', 'Sbiba', 'Thala',
  ],
  'Kebili': [
    'Kebili Nord', 'Douz', 'El Faouar', 'Kebili Sud', 'Souk El Ahad',
  ],
  'Kef': [
    'Le Kef Est', 'Dahmani', 'El Ksour', 'Jerissa', 'Kalaa El Khasba', 'Kalaat Sinane', 'Le Kef Ouest',
    'Le Sers', 'Nebeur', 'Sakiet Sidi Youssef', 'Tajerouine', 'Touiref',
  ],
  'Mahdia': [
    'Mahdia', 'Bou Merdes', 'Chorbane', 'El Jem', 'Hbira', 'Ksour Essaf', 'La Chebba', 'Melloulech',
    'Ouled Chamakh', 'Sidi Alouene', 'Souassi',
  ],
  'Mannouba': [
    'Mannouba', 'Borj El Amri', 'Douar Hicher', 'El Battan', 'Jedaida', 'Mornaguia', 'Oued Ellil', 'Tebourba',
  ],
  'Medenine': [
    'Medenine Nord', 'Ajim', 'Ben Guerdane', 'Beni Khedache', 'Houmet Essouk', 'Medenine Sud', 'Midoun',
    'Sidi Makhlouf', 'Zarzis',
  ],
  'Monastir': [
    'Monastir', 'Bekalta', 'Bembla', 'Beni Hassen', 'Jemmal', 'Ksar Helal', 'Ksibet El Medioun', 'Moknine',
    'Ouerdanine', 'Sahline', 'Sayada Lamta Bou Hjar', 'Teboulba', 'Zeramdine',
  ],
  'Nabeul': [
    'Nabeul', 'Beni Khalled', 'Beni Khiar', 'Bou Argoub', 'Dar Chaabane Elfehri', 'El Haouaria', 'El Mida',
    'Grombalia', 'Hammam El Ghez', 'Hammamet', 'Kelibia', 'Korba', 'Menzel Bouzelfa', 'Menzel Temime',
    'Soliman', 'Takelsa',
  ],
  'Sfax': [
    'Sfax Ville', 'Agareb', 'Bir Ali Ben Khelifa', 'El Amra', 'El Hencha', 'Esskhira', 'Ghraiba', 'Jebeniana',
    'Kerkenah', 'Mahras', 'Menzel Chaker', 'Sakiet Eddaier', 'Sakiet Ezzit', 'Sfax Est', 'Sfax Sud',
  ],
  'Sidi Bouzid': [
    'Sidi Bouzid Est', 'Ben Oun', 'Bir El Haffey', 'Cebbala', 'Jilma', 'Maknassy', 'Menzel Bouzaiene',
    'Mezzouna', 'Ouled Haffouz', 'Regueb', 'Sidi Bouzid Ouest', 'Souk Jedid',
  ],
  'Siliana': [
    'Siliana Nord', 'Bargou', 'Bou Arada', 'El Aroussa', 'Gaafour', 'Kesra', 'Le Krib', 'Makthar', 'Rohia',
    'Sidi Bou Rouis', 'Siliana Sud',
  ],
  'Sousse': [
    'Sousse Ville', 'Akouda', 'Bou Ficha', 'Enfidha', 'Hammam Sousse', 'Hergla', 'Kalaa El Kebira',
    'Kalaa Essghira', 'Kondar', 'Msaken', 'Sidi Bou Ali', 'Sidi El Heni', 'Sousse Jaouhara', 'Sousse Riadh',
  ],
  'Tataouine': [
    'Tataouine Nord', 'Bir Lahmar', 'Dhehiba', 'Ghomrassen', 'Remada', 'Smar', 'Tataouine Sud',
  ],
  'Tozeur': [
    'Tozeur', 'Degueche', 'Hezoua', 'Nefta', 'Tameghza',
  ],
  'Tunis': [
    'Tunis centre', 'Aouina', 'Bab Bhar', 'Bab Souika', 'Carthage', 'Cite El Khadra', 'El Hrairia',
    'El Kabbaria', 'El Kram', 'El Menzah', 'El Omrane', 'El Omrane Superieur', 'El Ouerdia', 'Essijoumi',
    'Ettahrir', 'Ezzouhour', 'Jebel Jelloud', 'Lac', 'La Goulette', 'La Marsa', 'La Medina', 'Le Bardo',
    'Sidi El Bechir', 'Sidi Hassine',
  ],
  'Zaghouan': [
    'Zaghouan', 'Bir Mcherga', 'El Fahs', 'Ennadhour', 'Hammam Zriba', 'Saouef',
  ],
};
