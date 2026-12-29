import type { PushLang } from '../push/send.js';
import type { NoticeKey } from './dates.js';

/**
 * A seasonal notice's words (Cris, 2026-12-29): the theme's greeting as the title, and a fun fact
 * of the date or, on the birthday, a wish. Greetings are the app's `season.greetings`, facts its
 * `season.facts` (src/app/core/i18n/messages): keep them in step.
 */
export const SEASON_TEXTS: Record<
  PushLang,
  {
    greetings: Record<Exclude<NoticeKey, 'birthday' | 'newYear'>, string> & {
      birthday: (name: string) => string;
      newYear: (year: number) => string;
    };
    facts: Record<NoticeKey, string>;
  }
> = {
  es: {
    greetings: {
      birthday: (name: string) => (name ? `¡Feliz cumpleaños, ${name}!` : '¡Feliz cumpleaños!'),
      newYear: (year: number) => `Feliz ${year}`,
      alasitas: 'Es Alasitas, que se multiplique tu cuenta',
      carnival: '¡Feliz Carnaval!',
      chineseNewYear: 'Feliz Año Nuevo Chino',
      oruro: '¡Feliz día, Oruro!',
      valentine: 'Feliz San Valentín',
      womensDay: 'Feliz Día de la Mujer',
      fathersDay: 'Feliz Día del Padre',
      easter: 'Felices Pascuas',
      childrensDay: 'Feliz Día del Niño',
      tarija: '¡Feliz día, Tarija!',
      laborDay: 'Feliz Día del Trabajo',
      wallStreet: 'Feliz aniversario, Wall Street',
      bitcoinPizza: 'Es Bitcoin Pizza Day',
      chuquisaca: '¡Feliz día, Chuquisaca!',
      mothersDay: 'Feliz Día de la Madre',
      teachersDay: 'Feliz Día del Maestro',
      july4: 'Happy 4th of July',
      laPaz: '¡Feliz día, La Paz!',
      bolivia: '¡Viva Bolivia!',
      flagDay: 'Día de la Bandera',
      brazil: 'Feliz Día de la Independencia de Brasil',
      cochabamba: '¡Feliz día, Cochabamba!',
      spring: 'Feliz Día de la Primavera y del Estudiante',
      santaCruz: '¡Feliz día, Santa Cruz y Pando!',
      bolivianWomen: 'Feliz Día de la Mujer Boliviana',
      halloween: 'Feliz Halloween',
      potosi: '¡Feliz día, Potosí!',
      beni: '¡Feliz día, Beni!',
      mensDay: 'Feliz Día del Hombre',
      fibonacci: 'Feliz Día de Fibonacci',
      thanksgiving: 'Happy Thanksgiving',
      christmas: 'Feliz Navidad',
    },
    facts: {
      birthday:
        'Que este nuevo año te traiga tus mejores operaciones. Gracias por ser parte de INDAB.',
      newYear: 'En Bolivia es tradición comer 12 uvas a la medianoche, una por cada deseo del año.',
      alasitas:
        'En Alasitas se compran miniaturas, como billetes y casitas, para que el Ekeko las haga realidad. Sus recorridos rituales en La Paz son Patrimonio de la UNESCO desde 2017.',
      carnival:
        'El Carnaval de Oruro fue declarado Obra Maestra del Patrimonio Oral e Inmaterial de la Humanidad por la UNESCO en 2001.',
      chineseNewYear:
        'Empieza con la luna nueva que cae entre el 21 de enero y el 20 de febrero, por eso su fecha cambia cada año.',
      oruro:
        'El 10 de febrero de 1781 Oruro se levantó contra la Corona española, con Sebastián Pagador.',
      valentine: 'Se celebra en honor a San Valentín, un sacerdote romano del siglo III.',
      womensDay: 'La ONU celebra el Día Internacional de la Mujer el 8 de marzo desde 1975.',
      fathersDay: 'En Bolivia se celebra el 19 de marzo, día de San José.',
      easter:
        'Su fecha cambia cada año: es el domingo después de la primera luna llena que sigue al 21 de marzo.',
      childrensDay:
        'Bolivia celebra a los niños el 12 de abril; muchos países lo hacen en otras fechas.',
      tarija: 'Tarija recuerda la Batalla de La Tablada, del 15 de abril de 1817.',
      laborDay:
        'El 1 de mayo recuerda a los trabajadores de Chicago que en 1886 pidieron la jornada de 8 horas.',
      wallStreet:
        'El 17 de mayo de 1792, 24 corredores firmaron el Acuerdo de Buttonwood bajo un árbol de Wall Street: así nació la Bolsa de Nueva York.',
      bitcoinPizza:
        'El 22 de mayo de 2010 Laszlo Hanyecz pagó 10.000 bitcoins por dos pizzas: la primera compra conocida con bitcoin.',
      chuquisaca: 'El 25 de mayo de 1809 Chuquisaca dio el primer grito libertario de América.',
      mothersDay:
        'Bolivia celebra a las madres el 27 de mayo, en honor a las heroínas de la Coronilla, en Cochabamba, en 1812.',
      teachersDay:
        'Recuerda el nacimiento de Modesto Omiste, llamado el padre de la educación boliviana, el 6 de junio de 1840.',
      july4: 'El 4 de julio de 1776 Estados Unidos aprobó su Declaración de Independencia.',
      laPaz: 'El 16 de julio de 1809 Pedro Domingo Murillo encabezó la revolución de La Paz.',
      bolivia: 'Bolivia declaró su independencia el 6 de agosto de 1825, en Chuquisaca, hoy Sucre.',
      flagDay: 'La bandera roja, amarilla y verde que conocemos se adoptó en 1851.',
      brazil:
        'Brasil se independizó de Portugal el 7 de septiembre de 1822, con el Grito do Ipiranga.',
      cochabamba: 'El 14 de septiembre de 1810 Cochabamba se sumó a la lucha por la independencia.',
      spring: 'Coincide con la llegada de la primavera al hemisferio sur.',
      santaCruz:
        'El 24 de septiembre de 1810 Santa Cruz se sumó a la lucha por la independencia, y Pando se creó ese mismo día de 1938.',
      bolivianWomen:
        'Recuerda a Adela Zamudio, poeta y educadora, nacida el 11 de octubre de 1854.',
      halloween: 'Viene de Samhain, una antigua fiesta celta que marcaba el fin de la cosecha.',
      potosi:
        'El 10 de noviembre de 1810 Potosí se sumó a la independencia. La ciudad es Patrimonio de la Humanidad desde 1987.',
      beni: 'El departamento del Beni se creó el 18 de noviembre de 1842.',
      mensDay: 'El Día Internacional del Hombre se celebra el 19 de noviembre desde 1999.',
      fibonacci:
        'Es el 23 de noviembre porque 11/23 forma 1, 1, 2, 3, el comienzo de la serie de Fibonacci, la misma de los niveles 0,618 y 1,618 de tu gráfico.',
      thanksgiving: 'Abraham Lincoln la hizo fiesta nacional de Estados Unidos en 1863.',
      christmas:
        'En Bolivia la cena de Nochebuena suele llevar picana, una sopa tradicional de carnes.',
    },
  },
  en: {
    greetings: {
      birthday: (name: string) => (name ? `Happy birthday, ${name}!` : 'Happy birthday!'),
      newYear: (year: number) => `Happy ${year}`,
      alasitas: "It's Alasitas, may your account multiply",
      carnival: 'Happy Carnival!',
      chineseNewYear: 'Happy Chinese New Year',
      oruro: 'Happy Oruro Day!',
      valentine: "Happy Valentine's Day",
      womensDay: "Happy Women's Day",
      fathersDay: "Happy Father's Day",
      easter: 'Happy Easter',
      childrensDay: "Happy Children's Day",
      tarija: 'Happy Tarija Day!',
      laborDay: 'Happy Labor Day',
      wallStreet: 'Happy anniversary, Wall Street',
      bitcoinPizza: "It's Bitcoin Pizza Day",
      chuquisaca: 'Happy Chuquisaca Day!',
      mothersDay: "Happy Mother's Day",
      teachersDay: "Happy Teachers' Day",
      july4: 'Happy 4th of July',
      laPaz: 'Happy La Paz Day!',
      bolivia: 'Long live Bolivia!',
      flagDay: 'Flag Day',
      brazil: 'Happy Brazilian Independence Day',
      cochabamba: 'Happy Cochabamba Day!',
      spring: "Happy Spring and Students' Day",
      santaCruz: 'Happy Santa Cruz and Pando Day!',
      bolivianWomen: "Happy Bolivian Women's Day",
      halloween: 'Happy Halloween',
      potosi: 'Happy Potosí Day!',
      beni: 'Happy Beni Day!',
      mensDay: "Happy Men's Day",
      fibonacci: 'Happy Fibonacci Day',
      thanksgiving: 'Happy Thanksgiving',
      christmas: 'Merry Christmas',
    },
    facts: {
      birthday: 'May this new year bring your best trades. Thank you for being part of INDAB.',
      newYear:
        'In Bolivia it is a tradition to eat 12 grapes at midnight, one for each wish of the year.',
      alasitas:
        "At Alasitas people buy miniatures, like bills and little houses, for the Ekeko to make them come true. Its ritual journeys in La Paz have been on UNESCO's heritage list since 2017.",
      carnival:
        'UNESCO proclaimed the Carnival of Oruro a Masterpiece of the Oral and Intangible Heritage of Humanity in 2001.',
      chineseNewYear:
        'It starts with the new moon that falls between January 21 and February 20, so its date changes every year.',
      oruro:
        'On February 10, 1781, Oruro rose up against the Spanish Crown, led by Sebastián Pagador.',
      valentine: 'It is held in honor of Saint Valentine, a Roman priest of the 3rd century.',
      womensDay: "The UN has marked International Women's Day on March 8 since 1975.",
      fathersDay: "In Bolivia it is celebrated on March 19, Saint Joseph's Day.",
      easter:
        'Its date changes every year: it is the Sunday after the first full moon following March 21.',
      childrensDay: 'Bolivia celebrates children on April 12; many countries do it on other dates.',
      tarija: 'Tarija remembers the Battle of La Tablada, fought on April 15, 1817.',
      laborDay: 'May 1 remembers the Chicago workers who called for the 8-hour day in 1886.',
      wallStreet:
        'On May 17, 1792, 24 brokers signed the Buttonwood Agreement under a tree on Wall Street: that is how the New York Stock Exchange began.',
      bitcoinPizza:
        'On May 22, 2010, Laszlo Hanyecz paid 10,000 bitcoins for two pizzas: the first known purchase with bitcoin.',
      chuquisaca: 'On May 25, 1809, Chuquisaca raised the first cry for freedom in the Americas.',
      mothersDay:
        'Bolivia celebrates mothers on May 27, honoring the heroines of La Coronilla, in Cochabamba, in 1812.',
      teachersDay:
        'It remembers the birth of Modesto Omiste, called the father of Bolivian education, on June 6, 1840.',
      july4: 'On July 4, 1776, the United States adopted its Declaration of Independence.',
      laPaz: 'On July 16, 1809, Pedro Domingo Murillo led the La Paz revolution.',
      bolivia: 'Bolivia declared its independence on August 6, 1825, in Chuquisaca, today Sucre.',
      flagDay: 'The red, yellow and green flag we know today was adopted in 1851.',
      brazil:
        'Brazil became independent from Portugal on September 7, 1822, with the Cry of Ipiranga.',
      cochabamba: 'On September 14, 1810, Cochabamba joined the fight for independence.',
      spring: 'It comes with the start of spring in the Southern Hemisphere.',
      santaCruz:
        'On September 24, 1810, Santa Cruz joined the fight for independence, and Pando was created on that same day in 1938.',
      bolivianWomen: 'It remembers Adela Zamudio, poet and teacher, born on October 11, 1854.',
      halloween:
        'It comes from Samhain, an old Celtic festival that marked the end of the harvest.',
      potosi:
        'On November 10, 1810, Potosí joined the independence movement. The city has been a World Heritage Site since 1987.',
      beni: 'The Beni department was created on November 18, 1842.',
      mensDay: "International Men's Day has been held on November 19 since 1999.",
      fibonacci:
        'It is November 23 because 11/23 reads 1, 1, 2, 3, the start of the Fibonacci sequence, the same behind the 0.618 and 1.618 levels on your chart.',
      thanksgiving: 'Abraham Lincoln made it a national holiday in the United States in 1863.',
      christmas: 'In Bolivia, Christmas Eve dinner often has picana, a traditional meat soup.',
    },
  },
  pt: {
    greetings: {
      birthday: (name: string) => (name ? `Feliz aniversário, ${name}!` : 'Feliz aniversário!'),
      newYear: (year: number) => `Feliz ${year}`,
      alasitas: 'É Alasitas, que sua conta se multiplique',
      carnival: 'Feliz Carnaval!',
      chineseNewYear: 'Feliz Ano-Novo Chinês',
      oruro: 'Feliz dia, Oruro!',
      valentine: 'Feliz Dia de São Valentim',
      womensDay: 'Feliz Dia da Mulher',
      fathersDay: 'Feliz Dia dos Pais',
      easter: 'Feliz Páscoa',
      childrensDay: 'Feliz Dia das Crianças',
      tarija: 'Feliz dia, Tarija!',
      laborDay: 'Feliz Dia do Trabalho',
      wallStreet: 'Feliz aniversário, Wall Street',
      bitcoinPizza: 'É Bitcoin Pizza Day',
      chuquisaca: 'Feliz dia, Chuquisaca!',
      mothersDay: 'Feliz Dia das Mães',
      teachersDay: 'Feliz Dia do Professor',
      july4: 'Happy 4th of July',
      laPaz: 'Feliz dia, La Paz!',
      bolivia: 'Viva a Bolívia!',
      flagDay: 'Dia da Bandeira',
      brazil: 'Feliz Dia da Independência',
      cochabamba: 'Feliz dia, Cochabamba!',
      spring: 'Feliz Dia da Primavera e do Estudante',
      santaCruz: 'Feliz dia, Santa Cruz e Pando!',
      bolivianWomen: 'Feliz Dia da Mulher Boliviana',
      halloween: 'Feliz Halloween',
      potosi: 'Feliz dia, Potosí!',
      beni: 'Feliz dia, Beni!',
      mensDay: 'Feliz Dia do Homem',
      fibonacci: 'Feliz Dia de Fibonacci',
      thanksgiving: 'Happy Thanksgiving',
      christmas: 'Feliz Natal',
    },
    facts: {
      birthday:
        'Que este novo ano traga suas melhores operações. Obrigado por fazer parte da INDAB.',
      newYear: 'Na Bolívia é tradição comer 12 uvas à meia-noite, uma para cada desejo do ano.',
      alasitas:
        'Na Alasitas se compram miniaturas, como notas e casinhas, para que o Ekeko as torne realidade. Seus percursos rituais em La Paz são Patrimônio da UNESCO desde 2017.',
      carnival:
        'A UNESCO declarou o Carnaval de Oruro Obra-Prima do Patrimônio Oral e Imaterial da Humanidade em 2001.',
      chineseNewYear:
        'Começa com a lua nova que cai entre 21 de janeiro e 20 de fevereiro, por isso sua data muda todo ano.',
      oruro:
        'Em 10 de fevereiro de 1781 Oruro se levantou contra a Coroa espanhola, com Sebastián Pagador.',
      valentine: 'É celebrado em honra de São Valentim, um sacerdote romano do século III.',
      womensDay: 'A ONU celebra o Dia Internacional da Mulher em 8 de março desde 1975.',
      fathersDay: 'Na Bolívia é celebrado em 19 de março, dia de São José.',
      easter: 'Sua data muda todo ano: é o domingo depois da primeira lua cheia após 21 de março.',
      childrensDay:
        'A Bolívia celebra as crianças em 12 de abril; muitos países fazem isso em outras datas.',
      tarija: 'Tarija lembra a Batalha de La Tablada, de 15 de abril de 1817.',
      laborDay:
        'O 1º de maio lembra os trabalhadores de Chicago que pediram a jornada de 8 horas em 1886.',
      wallStreet:
        'Em 17 de maio de 1792, 24 corretores assinaram o Acordo de Buttonwood sob uma árvore de Wall Street: assim nasceu a Bolsa de Nova York.',
      bitcoinPizza:
        'Em 22 de maio de 2010 Laszlo Hanyecz pagou 10.000 bitcoins por duas pizzas: a primeira compra conhecida com bitcoin.',
      chuquisaca: 'Em 25 de maio de 1809 Chuquisaca deu o primeiro grito de liberdade da América.',
      mothersDay:
        'A Bolívia celebra as mães em 27 de maio, em honra às heroínas da Coronilla, em Cochabamba, em 1812.',
      teachersDay:
        'Lembra o nascimento de Modesto Omiste, chamado o pai da educação boliviana, em 6 de junho de 1840.',
      july4: 'Em 4 de julho de 1776 os Estados Unidos aprovaram sua Declaração de Independência.',
      laPaz: 'Em 16 de julho de 1809 Pedro Domingo Murillo liderou a revolução de La Paz.',
      bolivia:
        'A Bolívia declarou sua independência em 6 de agosto de 1825, em Chuquisaca, hoje Sucre.',
      flagDay: 'A bandeira vermelha, amarela e verde que conhecemos foi adotada em 1851.',
      brazil:
        'O Brasil se tornou independente de Portugal em 7 de setembro de 1822, com o Grito do Ipiranga.',
      cochabamba: 'Em 14 de setembro de 1810 Cochabamba aderiu à luta pela independência.',
      spring: 'Coincide com a chegada da primavera no hemisfério sul.',
      santaCruz:
        'Em 24 de setembro de 1810 Santa Cruz aderiu à luta pela independência, e Pando foi criado nesse mesmo dia em 1938.',
      bolivianWomen: 'Lembra Adela Zamudio, poeta e educadora, nascida em 11 de outubro de 1854.',
      halloween: 'Vem do Samhain, uma antiga festa celta que marcava o fim da colheita.',
      potosi:
        'Em 10 de novembro de 1810 Potosí aderiu à independência. A cidade é Patrimônio da Humanidade desde 1987.',
      beni: 'O departamento do Beni foi criado em 18 de novembro de 1842.',
      mensDay: 'O Dia Internacional do Homem é celebrado em 19 de novembro desde 1999.',
      fibonacci:
        'É 23 de novembro porque 11/23 forma 1, 1, 2, 3, o começo da sequência de Fibonacci, a mesma dos níveis 0,618 e 1,618 do seu gráfico.',
      thanksgiving: 'Abraham Lincoln a tornou feriado nacional dos Estados Unidos em 1863.',
      christmas: 'Na Bolívia, a ceia de Natal costuma ter picana, uma sopa tradicional de carnes.',
    },
  },
};
