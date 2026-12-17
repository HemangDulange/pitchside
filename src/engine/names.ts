// Name pools for generated youth players. Fictional combinations.
import type { Rng } from './rng';
import type { LeagueId } from './types';

const POOLS: Record<string, { first: string[]; last: string[] }> = {
  England: {
    first: ['Jack', 'Harry', 'Charlie', 'George', 'Oliver', 'Alfie', 'Freddie', 'Archie', 'Leo', 'Oscar', 'Tommy', 'Jacob', 'Ethan', 'Mason', 'Kai', 'Reece', 'Callum', 'Lewis', 'Ben', 'Josh', 'Tyler', 'Jayden', 'Rhys', 'Luca', 'Ollie', 'Max', 'Sonny', 'Kian'],
    last: ['Smith', 'Jones', 'Taylor', 'Brown', 'Williams', 'Wilson', 'Johnson', 'Davies', 'Robinson', 'Wright', 'Thompson', 'Evans', 'Walker', 'White', 'Roberts', 'Green', 'Hall', 'Wood', 'Clarke', 'Hughes', 'Turner', 'Hill', 'Mitchell', 'Ward', 'Cooper', 'Morris', 'Bennett', 'Adeyemi', 'Okafor', 'Mensah', 'Asante', 'Campbell', 'Baker', 'Fletcher'],
  },
  Spain: {
    first: ['Pablo', 'Hugo', 'Álvaro', 'Mario', 'Daniel', 'Adrián', 'Sergio', 'Iker', 'Marc', 'Javier', 'Unai', 'Aitor', 'Rubén', 'Diego', 'Gonzalo', 'Nico', 'Pau', 'Martín'],
    last: ['García', 'Fernández', 'López', 'Martínez', 'Sánchez', 'Pérez', 'Gómez', 'Ruiz', 'Hernández', 'Díaz', 'Moreno', 'Muñoz', 'Romero', 'Navarro', 'Torres', 'Domínguez', 'Gil', 'Serrano', 'Ortega', 'Castillo'],
  },
  Italy: {
    first: ['Lorenzo', 'Francesco', 'Alessandro', 'Leonardo', 'Mattia', 'Andrea', 'Gabriele', 'Riccardo', 'Tommaso', 'Edoardo', 'Federico', 'Davide', 'Simone', 'Luca', 'Matteo', 'Nicolò'],
    last: ['Rossi', 'Russo', 'Ferrari', 'Esposito', 'Bianchi', 'Romano', 'Colombo', 'Ricci', 'Marino', 'Greco', 'Bruno', 'Gallo', 'Conti', 'De Luca', 'Mancini', 'Costa', 'Giordano', 'Rizzo', 'Lombardi', 'Moretti'],
  },
  Germany: {
    first: ['Lukas', 'Leon', 'Finn', 'Jonas', 'Paul', 'Felix', 'Elias', 'Noah', 'Luca', 'Ben', 'Tim', 'Jan', 'Niklas', 'Moritz', 'Julian', 'Maximilian', 'Tom', 'Kilian'],
    last: ['Müller', 'Schmidt', 'Schneider', 'Fischer', 'Weber', 'Meyer', 'Wagner', 'Becker', 'Schulz', 'Hoffmann', 'Koch', 'Richter', 'Klein', 'Wolf', 'Schröder', 'Neumann', 'Braun', 'Krüger', 'Hartmann', 'Lange'],
  },
  France: {
    first: ['Lucas', 'Hugo', 'Théo', 'Nathan', 'Mathis', 'Enzo', 'Louis', 'Rayan', 'Yanis', 'Adam', 'Kylian', 'Mohamed', 'Noah', 'Ibrahim', 'Moussa', 'Ethan', 'Bastien', 'Clément'],
    last: ['Martin', 'Bernard', 'Dubois', 'Thomas', 'Robert', 'Richard', 'Petit', 'Durand', 'Leroy', 'Moreau', 'Simon', 'Laurent', 'Lefebvre', 'Michel', 'Diallo', 'Traoré', 'Koné', 'Camara', 'Fofana', 'Mendy', 'Diop', 'Kanté'],
  },
  Netherlands: {
    first: ['Daan', 'Sem', 'Lucas', 'Milan', 'Levi', 'Luuk', 'Bram', 'Thijs', 'Jesse', 'Ruben', 'Stijn', 'Joep', 'Tijn', 'Sven', 'Jayden', 'Xavi'],
    last: ['de Jong', 'Jansen', 'de Vries', 'van den Berg', 'van Dijk', 'Bakker', 'Visser', 'Smit', 'Meijer', 'de Boer', 'Mulder', 'de Groot', 'Bos', 'Vos', 'Peters', 'Hendriks', 'Dekker', 'Brouwer'],
  },
  Portugal: {
    first: ['João', 'Rodrigo', 'Martim', 'Tiago', 'Diogo', 'Gonçalo', 'Francisco', 'Afonso', 'Rafael', 'Tomás', 'Duarte', 'Gustavo', 'Pedro', 'Vasco', 'Rúben', 'Nuno'],
    last: ['Silva', 'Santos', 'Ferreira', 'Pereira', 'Oliveira', 'Costa', 'Rodrigues', 'Martins', 'Sousa', 'Fernandes', 'Gonçalves', 'Gomes', 'Lopes', 'Marques', 'Almeida', 'Ribeiro', 'Pinto', 'Carvalho'],
  },
  Brazil: {
    first: ['Gabriel', 'Lucas', 'Matheus', 'Vitor', 'Pedro', 'Guilherme', 'Rafael', 'Thiago', 'Endrick', 'Kauã', 'Vinícius', 'Igor', 'Caio', 'Wesley', 'Davi', 'Luiz'],
    last: ['Silva', 'Souza', 'Lima', 'Santos', 'Oliveira', 'Rocha', 'Alves', 'Barbosa', 'Moura', 'Cardoso', 'Teixeira', 'Nascimento', 'Araújo', 'Freitas', 'Mendes', 'Correia'],
  },
  Argentina: {
    first: ['Santiago', 'Mateo', 'Thiago', 'Benjamín', 'Joaquín', 'Valentín', 'Franco', 'Facundo', 'Agustín', 'Tomás', 'Lautaro', 'Nicolás'],
    last: ['González', 'Rodríguez', 'Gómez', 'Fernández', 'López', 'Díaz', 'Romero', 'Sosa', 'Álvarez', 'Benítez', 'Acosta', 'Medina', 'Ríos', 'Funes'],
  },
  Belgium: {
    first: ['Arthur', 'Louis', 'Jules', 'Noah', 'Victor', 'Mathis', 'Lars', 'Warre', 'Senne', 'Mats', 'Robbe', 'Nathan'],
    last: ['Peeters', 'Janssens', 'Maes', 'Jacobs', 'Mertens', 'Willems', 'Claes', 'Goossens', 'Wouters', 'De Smet', 'Lambert', 'Dupont'],
  },
  Nigeria: {
    first: ['Chukwuemeka', 'Tobi', 'Ademola', 'Emeka', 'Samuel', 'Victor', 'Ifeanyi', 'Kelechi', 'Femi', 'Tunde', 'Musa', 'Daniel'],
    last: ['Okonkwo', 'Adebayo', 'Eze', 'Nwosu', 'Okoro', 'Balogun', 'Ogunleye', 'Ibrahim', 'Bello', 'Uche', 'Afolabi', 'Chukwu'],
  },
  Ireland: {
    first: ['Seán', 'Conor', 'Cian', 'Darragh', 'Oisín', 'Fionn', 'Rory', 'Eoin', 'Tadhg', 'Liam', 'Callum', 'Adam'],
    last: ['Murphy', 'Kelly', 'O\'Sullivan', 'Walsh', 'O\'Brien', 'Byrne', 'Ryan', 'O\'Connor', 'Doyle', 'McCarthy', 'Gallagher', 'Kavanagh'],
  },
  Scotland: {
    first: ['Lewis', 'Ross', 'Calum', 'Euan', 'Fraser', 'Kyle', 'Jamie', 'Finlay', 'Lachlan', 'Cameron'],
    last: ['MacDonald', 'Campbell', 'Stewart', 'Robertson', 'Thomson', 'Anderson', 'Murray', 'Fraser', 'McLean', 'Reid'],
  },
  Ghana: {
    first: ['Kwame', 'Kofi', 'Yaw', 'Kwabena', 'Kojo', 'Nana', 'Emmanuel', 'Isaac', 'Prince', 'Felix'],
    last: ['Mensah', 'Boateng', 'Owusu', 'Asamoah', 'Osei', 'Agyemang', 'Appiah', 'Darko', 'Ofori', 'Amoah'],
  },
  Mexico: {
    first: ['Santiago', 'Diego', 'Emiliano', 'Alejandro', 'Luis', 'Jorge', 'Héctor', 'Raúl', 'Iván', 'Erick', 'César', 'Uriel'],
    last: ['Hernández', 'García', 'Martínez', 'López', 'González', 'Ramírez', 'Flores', 'Vargas', 'Castro', 'Ruiz', 'Ortiz', 'Guzmán'],
  },
  'Saudi Arabia': {
    first: ['Abdullah', 'Mohammed', 'Faisal', 'Salem', 'Nasser', 'Turki', 'Fahad', 'Saud', 'Hassan', 'Khalid', 'Yasser', 'Ali'],
    last: ['Al-Dawsari', 'Al-Shahrani', 'Al-Faraj', 'Al-Ghamdi', 'Al-Qahtani', 'Al-Otaibi', 'Al-Malki', 'Al-Harbi', 'Al-Shehri', 'Al-Zahrani'],
  },
  Egypt: {
    first: ['Mohamed', 'Ahmed', 'Mahmoud', 'Omar', 'Karim', 'Mostafa', 'Hossam', 'Amr', 'Tarek', 'Ziad'],
    last: ['Salah', 'Hassan', 'Abdelaziz', 'Fathy', 'El-Shenawy', 'Hamdy', 'Ashour', 'Kahraba', 'Hegazy', 'Trezeguet'],
  },
  Japan: {
    first: ['Haruto', 'Yuto', 'Sota', 'Ren', 'Kaito', 'Takumi', 'Daichi', 'Riku', 'Hiroki', 'Kenta', 'Shota', 'Yuki'],
    last: ['Sato', 'Suzuki', 'Takahashi', 'Tanaka', 'Watanabe', 'Ito', 'Yamamoto', 'Nakamura', 'Kobayashi', 'Kato', 'Endo', 'Mitoma'],
  },
  Morocco: {
    first: ['Youssef', 'Achraf', 'Hamza', 'Ilias', 'Anas', 'Ayoub', 'Bilal', 'Mehdi', 'Zakaria', 'Adam'],
    last: ['El Amrani', 'Benali', 'Ziani', 'El Idrissi', 'Bouzid', 'Haddad', 'Chakir', 'Mansouri', 'Tahiri', 'Alaoui'],
  },
};

/** Nationality mix for youth intakes by league. */
const MIX: Record<LeagueId, [string, number][]> = {
  GB1: [['England', 55], ['Ireland', 5], ['Scotland', 4], ['France', 6], ['Nigeria', 5], ['Ghana', 4], ['Spain', 4], ['Portugal', 4], ['Netherlands', 4], ['Brazil', 3], ['Belgium', 3], ['Germany', 3]],
  ENG2: [['England', 70], ['Ireland', 8], ['Scotland', 7], ['Nigeria', 5], ['Ghana', 4], ['France', 3], ['Netherlands', 3]],
  ES1: [['Spain', 72], ['Argentina', 6], ['Morocco', 6], ['Brazil', 5], ['France', 5], ['Portugal', 3], ['Nigeria', 3]],
  IT1: [['Italy', 70], ['Argentina', 6], ['France', 6], ['Brazil', 5], ['Nigeria', 4], ['Morocco', 4], ['Germany', 5]],
  L1: [['Germany', 70], ['France', 6], ['Netherlands', 5], ['Belgium', 4], ['Ghana', 5], ['Nigeria', 5], ['Spain', 5]],
  FR1: [['France', 75], ['Morocco', 7], ['Belgium', 5], ['Nigeria', 4], ['Ghana', 4], ['Portugal', 5]],
  NL1: [['Netherlands', 75], ['Belgium', 8], ['Morocco', 6], ['Ghana', 4], ['Brazil', 4], ['Germany', 3]],
  PO1: [['Portugal', 68], ['Brazil', 18], ['Spain', 5], ['Argentina', 4], ['France', 5]],
  ES2: [['Spain', 82], ['Argentina', 5], ['Morocco', 5], ['Brazil', 4], ['France', 4]],
  IT2: [['Italy', 82], ['Argentina', 5], ['France', 5], ['Brazil', 4], ['Nigeria', 4]],
  L2: [['Germany', 82], ['Netherlands', 5], ['Ghana', 5], ['France', 4], ['Spain', 4]],
  FR2: [['France', 84], ['Morocco', 7], ['Belgium', 4], ['Nigeria', 5]],
  NL2: [['Netherlands', 85], ['Belgium', 7], ['Morocco', 5], ['Ghana', 3]],
  PO2: [['Portugal', 78], ['Brazil', 15], ['Spain', 4], ['France', 3]],
  ENG3: [['England', 82], ['Ireland', 7], ['Scotland', 6], ['Wales', 5]],
  ES3: [['Spain', 92], ['Argentina', 4], ['Morocco', 4]],
  IT3: [['Italy', 92], ['Argentina', 4], ['Brazil', 4]],
  L3: [['Germany', 92], ['Netherlands', 4], ['Ghana', 4]],
  FR3: [['France', 90], ['Morocco', 6], ['Belgium', 4]],
  NL3: [['Netherlands', 94], ['Belgium', 6]],
  PO3: [['Portugal', 90], ['Brazil', 10]],
  WLD: [['Brazil', 40], ['Argentina', 30], ['Mexico', 15], ['Japan', 15]],
};

/** Towns and suffixes for generated lower-league cup clubs, by lower-league id. */
const TOWNS: Record<string, { towns: string[]; suffixes: string[]; pattern: 'town-suffix' | 'prefix-town' }> = {
  ENG3: {
    towns: [
      'Ashford', 'Barrow', 'Basingstoke', 'Bedford', 'Billericay', 'Boston', 'Braintree', 'Bromsgrove', 'Buxton', 'Chelmsford',
      'Chesham', 'Chorley', 'Darlington', 'Dartford', 'Dorking', 'Dover', 'Eastleigh', 'Ebbsfleet', 'Gateshead', 'Gloucester',
      'Grantham', 'Halifax', 'Harrogate', 'Hastings', 'Hemel', 'Hereford', 'Hitchin', 'Kettering', 'Kidderminster', 'King\'s Lynn',
      'Leamington', 'Lowestoft', 'Macclesfield', 'Maidenhead', 'Maidstone', 'Mansfield', 'Margate', 'Matlock', 'Morecambe', 'Nuneaton',
      'Oldham', 'Oxford City', 'Rochdale', 'Salisbury', 'Scarborough', 'Scunthorpe', 'Slough', 'Solihull', 'Southport', 'Spennymoor',
      'Stafford', 'Stevenage', 'Stockport', 'Sutton', 'Tamworth', 'Telford', 'Tonbridge', 'Truro', 'Walsall', 'Weymouth',
      'Whitby', 'Woking', 'Worksop', 'Wrexham', 'Yeovil', 'York', 'Altrincham', 'Banbury', 'Carlisle', 'Crawley',
    ],
    suffixes: ['Town', 'United', 'City', 'Athletic', 'Rovers', 'Borough', 'Wanderers', 'Albion', 'County', 'FC'],
    pattern: 'town-suffix',
  },
  ES3: {
    towns: ['Ponferrada', 'Burgos', 'Huesca', 'Mirandés', 'Lorca', 'Talavera', 'Zamora', 'Linares', 'Jaén', 'Ourense', 'Lugo', 'Ferrol',
      'Algeciras', 'Badajoz', 'Mérida', 'Cáceres', 'Logroño', 'Teruel', 'Alcoyano', 'Ibiza', 'Melilla', 'Ceuta', 'Murcia', 'Cartagena',
      'Córdoba', 'Huelva', 'Guadalajara', 'Toledo', 'Segovia', 'Palencia', 'Gijón Sur', 'Avilés', 'Sabadell', 'Terrassa', 'Lleida', 'Reus'],
    suffixes: ['CF', 'CD', 'UD', 'SD', 'Atlético', 'Deportivo', 'Racing', 'Real'],
    pattern: 'prefix-town',
  },
  IT3: {
    towns: ['Pescara', 'Ternana', 'Perugia', 'Arezzo', 'Siena', 'Livorno', 'Lucchese', 'Rimini', 'Ancona', 'Foggia', 'Taranto', 'Potenza',
      'Trapani', 'Catania', 'Messina', 'Avellino', 'Benevento', 'Casertana', 'Vicenza', 'Padova', 'Triestina', 'Mantova', 'Lecco', 'Novara',
      'Alessandria', 'Pro Vercelli', 'Piacenza', 'Carrarese', 'Pontedera', 'Gubbio', 'Fermana', 'Latina', 'Crotone', 'Picerno'],
    suffixes: ['Calcio', 'FC', 'AC', 'US', 'SSD'],
    pattern: 'town-suffix',
  },
  L3: {
    towns: ['Aachen', 'Saarbrücken', 'Rostock', 'Dresden', 'Magdeburg', 'Osnabrück', 'Essen', 'Duisburg', 'Wiesbaden', 'Mannheim', 'Ulm',
      'Ingolstadt', 'Unterhaching', 'Verl', 'Sandhausen', 'Cottbus', 'Zwickau', 'Aue', 'Jena', 'Halle', 'Lübeck', 'Meppen', 'Oldenburg',
      'Havelse', 'Würzburg', 'Regensburg', 'Offenbach', 'Trier', 'Koblenz', 'Homburg', 'Elversberg', 'Lotte', 'Wuppertal', 'Kassel'],
    suffixes: ['FC', 'SV', 'VfB', 'SC', 'TSV', 'VfL', '1. FC', 'SpVgg'],
    pattern: 'prefix-town',
  },
  FR3: {
    towns: ['Quevilly', 'Rouen', 'Dunkerque', 'Boulogne', 'Valenciennes', 'Amiens', 'Caen', 'Laval', 'Le Mans', 'Orléans', 'Tours', 'Niort',
      'Châteauroux', 'Bourg', 'Annecy', 'Grenoble', 'Nîmes', 'Sète', 'Béziers', 'Rodez', 'Pau', 'Bastia', 'Dijon', 'Sochaux', 'Nancy',
      'Épinal', 'Calais', 'Cholet', 'Concarneau', 'Guingamp', 'Versailles', 'Créteil', 'Red Star', 'Fleury', 'Villefranche', 'Martigues'],
    suffixes: ['FC', 'US', 'AS', 'Stade', 'Olympique', 'SC'],
    pattern: 'prefix-town',
  },
  NL3: {
    towns: ['Den Bosch', 'Dordrecht', 'Helmond', 'Maastricht', 'Oss', 'Eindhoven', 'Velsen', 'Katwijk', 'Spakenburg', 'Rijnsburg', 'Hoek',
      'IJsselmeervogels', 'Kozakken', 'Quick Boys', 'Noordwijk', 'Scheveningen', 'Lisse', 'Hardenberg', 'Harkemase', 'Excelsior Maassluis',
      'Barendrecht', 'GVVV', 'De Treffers', 'HHC', 'AFC', 'Jong Utrecht', 'Staphorst', 'Urk', 'Volendam B', 'Rohda'],
    suffixes: ['FC', 'SV', 'VV', 'BV'],
    pattern: 'town-suffix',
  },
  PO3: {
    towns: ['Leixões', 'Penafiel', 'Feirense', 'Oliveirense', 'Académica', 'Beira-Mar', 'Torreense', 'Mafra', 'Oriental', 'Belenenses',
      'Varzim', 'Trofense', 'Felgueiras', 'Fafe', 'Lusitânia', 'Paços', 'Covilhã', 'Leiria', 'Olhanense', 'Louletano', 'Amora', 'Sintrense',
      'Caldas', 'Anadia', 'Vianense', 'Braga B', 'Montalegre', 'Canelas', 'Gondomar', 'Salgueiros'],
    suffixes: ['FC', 'SC', 'CD', 'GD', 'UD'],
    pattern: 'prefix-town',
  },
};

/** A generated lower-league club name (unique against `taken`). */
export function minnowClubName(league: string, rng: Rng, taken: Set<string>): string {
  const t = TOWNS[league] ?? TOWNS.ENG3;
  for (let i = 0; i < 200; i++) {
    const town = rng.pick(t.towns);
    const suffix = rng.pick(t.suffixes);
    const name = town.includes(' ') ? town : t.pattern === 'town-suffix' ? `${town} ${suffix}` : `${suffix} ${town}`;
    if (!taken.has(name)) { taken.add(name); return name; }
  }
  const name = `${rng.pick(t.towns)} ${taken.size}`;
  taken.add(name);
  return name;
}

/** A name from one nation's pool (generated rest-of-the-world squads). */
export function nationName(nation: string, rng: Rng): string {
  const pool = POOLS[nation] ?? POOLS.Brazil;
  return `${rng.pick(pool.first)} ${rng.pick(pool.last)}`;
}

export function youthName(league: LeagueId, rng: Rng): { name: string; nation: string } {
  const mix = MIX[league] ?? MIX.GB1;
  const nation = mix[rng.weighted(mix.map((m) => m[1]))][0];
  const pool = POOLS[nation] ?? POOLS.England;
  return { name: `${rng.pick(pool.first)} ${rng.pick(pool.last)}`, nation };
}
