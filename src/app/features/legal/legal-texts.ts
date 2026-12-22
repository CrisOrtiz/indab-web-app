import type { Language } from '../../core/i18n/i18n.service';

/**
 * INDAB's legal texts (Cris, 2026-12-15): a risk notice, short terms of use and a privacy note.
 * Users read them at `/legal` and accept them on the account setup page; the acceptance is kept
 * per user with its version (`LEGAL_VERSION` in `core/legal/legal.ts`). They live here and not in
 * `core/i18n/messages` because they are long and only two lazy pages need them, so they stay out
 * of the app's first download.
 *
 * Changing any text: set a new `LEGAL_VERSION` (every user then accepts again on entering) and
 * the `updated` line, in the three languages. The privacy note describes what the code stores
 * and sends; keep it true when a feature starts storing or sending something new.
 */
export type LegalDocId = 'risk' | 'terms' | 'privacy';

/** A part of a text: a paragraph, a list of points, or both. */
export interface LegalSection {
  heading: string;
  text?: string;
  points?: readonly string[];
}

export interface LegalDoc {
  id: LegalDocId;
  title: string;
  intro: string;
  sections: readonly LegalSection[];
}

export interface LegalTexts {
  /** "Last updated" line, matching `LEGAL_VERSION`. */
  updated: string;
  /** Always risk, terms, privacy, in that order. */
  docs: readonly [LegalDoc, LegalDoc, LegalDoc];
}

const es: LegalTexts = {
  updated: 'Última actualización: 15 de diciembre de 2026',
  docs: [
    {
      id: 'risk',
      title: 'Aviso de riesgo',
      intro:
        'Lee esto antes de operar con dinero real, desde INDAB o desde cualquier otra plataforma.',
      sections: [
        {
          heading: 'El trading puede hacerte perder dinero',
          points: [
            'Operar CFD, forex, metales, índices o criptomonedas con apalancamiento es de alto riesgo. El apalancamiento multiplica las ganancias y también las pérdidas, y puedes perder todo el dinero de tu cuenta en poco tiempo.',
            'Opera solo con dinero que puedas permitirte perder.',
            'Los resultados pasados, los de la práctica y los de otras personas no garantizan tus resultados futuros.',
          ],
        },
        {
          heading: 'Nada de esto es asesoría financiera',
          points: [
            'Las clases, el material, la práctica, los indicadores, las mentorías y las respuestas de la IA son educativos. No son asesoría financiera ni una recomendación de comprar o vender.',
            'La IA puede equivocarse: puede leer mal el gráfico, marcar niveles que no sirven o sacar conclusiones con pocos datos. Revisa siempre su análisis antes de decidir.',
          ],
        },
        {
          heading: 'Tú decides y respondes por tus operaciones',
          points: [
            'Cada orden que envías desde Operar la decides tú. INDAB solo la pasa a tu broker a través de cTrader y nunca abre operaciones por su cuenta.',
            'Los precios, la ejecución y el saldo son los de tu broker y cTrader. Puede haber deslizamiento, demoras, desconexiones o mantenimiento que afecten tus órdenes.',
            'Antes de una decisión importante, confirma tus posiciones y tu saldo en cTrader o con tu broker.',
          ],
        },
      ],
    },
    {
      id: 'terms',
      title: 'Términos de uso',
      intro:
        'Al usar INDAB aceptas estas reglas. Son cortas a propósito: si algo no está claro, pregúntale a un administrador de INDAB.',
      sections: [
        {
          heading: 'Qué es INDAB',
          text: 'INDAB es la plataforma de INDAB Academy para aprender trading y para que su equipo use herramientas como la práctica, Fondeos, Operar y la IA del gráfico. Algunas herramientas solo se abren cuando un administrador te las activa.',
        },
        {
          heading: 'Tu cuenta',
          points: [
            'Usa tus datos reales y una sola cuenta por persona.',
            'Cuida tu contraseña y no compartas tu acceso. Si ves una sesión que no reconoces, ciérrala desde tu perfil y avisa a un administrador.',
          ],
        },
        {
          heading: 'Uso correcto',
          points: [
            'No intentes ver ni cambiar datos de otras personas, ni saltarte los límites de la app.',
            'No automatices ni satures la app, por ejemplo con programas que hagan pedidos sin parar.',
            'El material de estudio es solo para quienes están en la academia: no lo copies ni lo compartas fuera de ella.',
          ],
        },
        {
          heading: 'Propiedad intelectual',
          points: [
            'La app INDAB, su código, su diseño y sus indicadores propios son de Cristhian Edwin Ortiz Mercado, que los ofrece como aporte social a la comunidad INDAB Academy.',
            'La marca, los logos y el material de estudio de INDAB Academy son de INDAB Academy y de sus autores.',
            'Puedes usar todo esto solo dentro de INDAB y para aprender. No puedes copiarlo, grabarlo, venderlo, publicarlo ni usarlo para crear un producto parecido.',
            'Lo que tú subes (estrategias, fuentes, notas, reseñas) sigue siendo tuyo, y nos das permiso para guardarlo y mostrarlo en la app para darte el servicio, incluida la página pública si destacamos tu reseña.',
          ],
        },
        {
          heading: 'Tus cuentas de trading',
          points: [
            'En Operar y Fondeos solo conectas tus propias cuentas de cTrader, dando tú el permiso en la página de cTrader. Nunca conectes ni operes cuentas de otra persona.',
            'Cada operación es tu decisión y tu responsabilidad. Puedes desconectar cTrader cuando quieras, desde INDAB o desde cTrader.',
          ],
        },
        {
          heading: 'La app puede fallar o cambiar',
          points: [
            'INDAB está en desarrollo continuo. Puede tener errores, mostrar datos atrasados o dejar de funcionar por un tiempo, también cuando cTrader, tu broker o Google tienen problemas o mantenimiento.',
            'Podemos cambiar, pausar o quitar funciones en cualquier momento.',
          ],
        },
        {
          heading: 'Responsabilidad',
          text: 'INDAB se ofrece tal como está. En la medida en que la ley lo permita, INDAB no responde por pérdidas de trading, por decisiones tomadas con la información de la app ni por fallas de servicios de terceros como cTrader, tu broker, Google o los proveedores de IA.',
        },
        {
          heading: 'Suspensión',
          text: 'Si alguien usa mal la app o pone en riesgo a otras personas, un administrador puede quitarle el acceso a una herramienta o a su cuenta.',
        },
        {
          heading: 'Cambios a estos textos',
          text: 'Si cambiamos el aviso de riesgo, estos términos o la nota de privacidad, te pediremos aceptarlos de nuevo la próxima vez que entres.',
        },
      ],
    },
    {
      id: 'privacy',
      title: 'Nota de privacidad',
      intro: 'Qué datos guarda INDAB, quién los ve y a quién se envían.',
      sections: [
        {
          heading: 'Lo que guardamos',
          points: [
            'Tu cuenta: nombre, correo, fecha de nacimiento, WhatsApp si lo das, foto si la subes, tu zona horaria y los navegadores donde tienes la sesión abierta (navegador y sistema).',
            'Tu actividad en la academia: prácticas y sus operaciones, evaluaciones, formularios, notas de tus mentores, reseñas, notificaciones, y tus ajustes y dibujos del gráfico.',
            'Fondeos: las cuentas que registras, con sus saldos diarios, notas, inversores y metas.',
            'cTrader, si lo conectas: el permiso que te da cTrader, guardado cifrado en el servidor (nadie lo puede leer desde la app); la lista de tus cuentas de cTrader; y lo que se sincroniza: saldos de cierre, depósitos, retiros y un resumen diario de operaciones. Cada orden que das desde Operar, también las rechazadas, queda en un registro para revisar fallas.',
            'IA: tus últimas 25 preguntas con sus respuestas, cuántas preguntas haces por día y el texto de las fuentes que subes a "Mi estrategia".',
            'Los errores de la app que te ocurren, para poder corregirlos.',
          ],
        },
        {
          heading: 'Quién lo ve',
          points: [
            'Los mentores y administradores de INDAB ven tu perfil y tu actividad en la academia para acompañarte.',
            'Tus cuentas de Fondeos solo las ven los mentores o administradores con quienes las compartes.',
            'Tus preguntas a la IA solo las ves tú. El registro de órdenes de Operar solo lo ve el administrador técnico de INDAB.',
            'Si escribes una reseña y un administrador la destaca, se muestra en la página pública con el nombre que elegiste.',
            'Si inviertes con Eleva, tus datos de inversión los cargan los administradores y solo los ven ellos y tú.',
          ],
        },
        {
          heading: 'A quién se envían',
          points: [
            'Google (Firebase y Google Cloud) aloja la app y guarda los datos; la base de datos está en Santiago de Chile. Google reCAPTCHA protege la app de abusos y, si entras con Google, Google confirma quién eres.',
            'cTrader (Spotware) y tu broker: cuando conectas tu cuenta, INDAB lee de ahí tus datos de trading y envía las órdenes que tú das.',
            'Proveedores de IA: cuando usas la IA del gráfico, se envían a Google (Gemini), y a Groq si Gemini no responde, las velas e indicadores del rango, una imagen pequeña del gráfico (puede mostrar las líneas de tus órdenes y posiciones), tus dibujos, tu pregunta y el texto de tus fuentes de "Mi estrategia". No se envían tu nombre, tu correo ni los datos de tu cuenta de cTrader.',
            'Gemini se usa en su plan gratuito, en el que Google puede usar lo que recibe para mejorar sus productos. No pongas datos personales en tus preguntas ni en tus fuentes.',
            'Algunas páginas cargan datos de terceros directamente en tu navegador: Binance para los precios de la práctica y TradingView para el calendario económico.',
          ],
        },
        {
          heading: 'Tus opciones',
          points: [
            'Puedes corregir tus datos y tu foto en tu perfil, y cerrar la sesión de otros navegadores.',
            'Puedes borrar tus preguntas a la IA y tus fuentes de "Mi estrategia".',
            'Puedes quitarle a INDAB el acceso a cTrader cuando quieras, desde Operar o Fondeos, y se borra el permiso guardado. También puedes quitarlo desde cTrader.',
            'Para borrar tu cuenta o pedir una copia de tus datos, pídeselo a un administrador de INDAB.',
          ],
        },
      ],
    },
  ],
};

const en: LegalTexts = {
  updated: 'Last updated: December 15, 2026',
  docs: [
    {
      id: 'risk',
      title: 'Risk notice',
      intro: 'Read this before trading with real money, from INDAB or from any other platform.',
      sections: [
        {
          heading: 'Trading can lose you money',
          points: [
            'Trading CFDs, forex, metals, indices or crypto with leverage is high risk. Leverage multiplies gains and losses alike, and you can lose all the money in your account in a short time.',
            'Only trade with money you can afford to lose.',
            'Past results, practice results and other people’s results do not guarantee your future results.',
          ],
        },
        {
          heading: 'None of this is financial advice',
          points: [
            'The classes, material, practice, indicators, mentoring and the AI’s answers are educational. They are not financial advice or a recommendation to buy or sell.',
            'The AI can be wrong: it can misread the chart, mark levels that don’t work or draw conclusions from little data. Always check its analysis before you decide.',
          ],
        },
        {
          heading: 'You decide, and you answer for your trades',
          points: [
            'Every order you send from Operar is your decision. INDAB only passes it to your broker through cTrader and never opens trades on its own.',
            'Prices, execution and balance are your broker’s and cTrader’s. Slippage, delays, disconnections or maintenance can affect your orders.',
            'Before an important decision, check your positions and balance in cTrader or with your broker.',
          ],
        },
      ],
    },
    {
      id: 'terms',
      title: 'Terms of use',
      intro:
        'By using INDAB you accept these rules. They are short on purpose: if anything is unclear, ask an INDAB administrator.',
      sections: [
        {
          heading: 'What INDAB is',
          text: 'INDAB is INDAB Academy’s platform for learning to trade and for its team to use tools such as practice, Fondeos, Operar and the chart AI. Some tools only open once an administrator turns them on for you.',
        },
        {
          heading: 'Your account',
          points: [
            'Use your real details and one account per person.',
            'Keep your password safe and do not share your access. If you see a session you don’t recognize, sign it out from your profile and tell an administrator.',
          ],
        },
        {
          heading: 'Fair use',
          points: [
            'Do not try to see or change other people’s data, or get around the app’s limits.',
            'Do not automate or flood the app, for example with programs that send requests nonstop.',
            'The study material is only for people in the academy: do not copy it or share it outside.',
          ],
        },
        {
          heading: 'Intellectual property',
          points: [
            'The INDAB app, its code, its design and its own indicators belong to Cristhian Edwin Ortiz Mercado, who offers them as a social contribution to the INDAB Academy community.',
            'The INDAB Academy brand, logos and study material belong to INDAB Academy and their authors.',
            'You may use all of this only inside INDAB and to learn. You may not copy, record, sell or publish it, or use it to build a similar product.',
            'What you upload (strategies, sources, notes, reviews) stays yours, and you let us store it and show it in the app to provide the service, including the public page if we feature your review.',
          ],
        },
        {
          heading: 'Your trading accounts',
          points: [
            'In Operar and Fondeos you only connect your own cTrader accounts, giving permission yourself on cTrader’s page. Never connect or trade someone else’s accounts.',
            'Every trade is your decision and your responsibility. You can disconnect cTrader whenever you like, from INDAB or from cTrader.',
          ],
        },
        {
          heading: 'The app can fail or change',
          points: [
            'INDAB is under continuous development. It can have bugs, show late data or stop working for a while, including when cTrader, your broker or Google have problems or maintenance.',
            'We can change, pause or remove features at any time.',
          ],
        },
        {
          heading: 'Liability',
          text: 'INDAB is provided as is. As far as the law allows, INDAB is not liable for trading losses, for decisions made with the app’s information or for failures of third-party services such as cTrader, your broker, Google or the AI providers.',
        },
        {
          heading: 'Suspension',
          text: 'If someone misuses the app or puts other people at risk, an administrator can remove their access to a tool or to their account.',
        },
        {
          heading: 'Changes to these texts',
          text: 'If we change the risk notice, these terms or the privacy note, we will ask you to accept them again the next time you sign in.',
        },
      ],
    },
    {
      id: 'privacy',
      title: 'Privacy note',
      intro: 'What data INDAB keeps, who sees it and who it is sent to.',
      sections: [
        {
          heading: 'What we keep',
          points: [
            'Your account: name, email, date of birth, WhatsApp if you give it, photo if you upload one, your time zone and the browsers you are signed in on (browser and system).',
            'Your activity in the academy: practice sessions and their trades, evaluations, forms, your mentors’ notes, reviews, notifications, and your chart settings and drawings.',
            'Fondeos: the accounts you log, with their daily balances, notes, investors and goals.',
            'cTrader, if you connect it: the permission cTrader gives, kept encrypted on the server (nobody can read it from the app); the list of your cTrader accounts; and what is synced: closing balances, deposits, withdrawals and a daily summary of trades. Every order you give from Operar, refused ones too, goes into a log used to look into failures.',
            'AI: your last 25 questions with their answers, how many questions you ask per day and the text of the sources you add to "My strategy".',
            'App errors that happen to you, so we can fix them.',
          ],
        },
        {
          heading: 'Who sees it',
          points: [
            'INDAB’s mentors and administrators see your profile and your academy activity in order to guide you.',
            'Your Fondeos accounts are only seen by the mentors or administrators you share them with.',
            'Only you see your AI questions. Only INDAB’s technical administrator sees the Operar order log.',
            'If you write a review and an administrator features it, it shows on the public page with the name you chose.',
            'If you invest with Eleva, your investment data is entered by the administrators and only they and you see it.',
          ],
        },
        {
          heading: 'Who it is sent to',
          points: [
            'Google (Firebase and Google Cloud) hosts the app and stores the data; the database is in Santiago, Chile. Google reCAPTCHA protects the app from abuse and, if you sign in with Google, Google confirms who you are.',
            'cTrader (Spotware) and your broker: when you connect your account, INDAB reads your trading data from there and sends the orders you give.',
            'AI providers: when you use the chart AI, the range’s candles and indicators, a small picture of the chart (it can show your order and position lines), your drawings, your question and the text of your "My strategy" sources are sent to Google (Gemini), and to Groq if Gemini doesn’t answer. Your name, your email and your cTrader account details are not sent.',
            'Gemini is used on its free plan, where Google may use what it receives to improve its products. Don’t put personal data in your questions or your sources.',
            'Some pages load third-party data straight into your browser: Binance for practice prices and TradingView for the economic calendar.',
          ],
        },
        {
          heading: 'Your choices',
          points: [
            'You can correct your details and photo in your profile, and sign out other browsers.',
            'You can delete your AI questions and your "My strategy" sources.',
            'You can remove INDAB’s access to cTrader whenever you like, from Operar or Fondeos, and the saved permission is deleted. You can also remove it from cTrader.',
            'To delete your account or ask for a copy of your data, ask an INDAB administrator.',
          ],
        },
      ],
    },
  ],
};

const pt: LegalTexts = {
  updated: 'Última atualização: 15 de dezembro de 2026',
  docs: [
    {
      id: 'risk',
      title: 'Aviso de risco',
      intro:
        'Leia isto antes de operar com dinheiro real, pelo INDAB ou por qualquer outra plataforma.',
      sections: [
        {
          heading: 'O trading pode fazer você perder dinheiro',
          points: [
            'Operar CFDs, forex, metais, índices ou criptomoedas com alavancagem é de alto risco. A alavancagem multiplica os ganhos e também as perdas, e você pode perder todo o dinheiro da sua conta em pouco tempo.',
            'Opere apenas com dinheiro que você pode se dar ao luxo de perder.',
            'Resultados passados, os da prática e os de outras pessoas não garantem os seus resultados futuros.',
          ],
        },
        {
          heading: 'Nada disto é consultoria financeira',
          points: [
            'As aulas, o material, a prática, os indicadores, as mentorias e as respostas da IA são educativos. Não são consultoria financeira nem uma recomendação de compra ou venda.',
            'A IA pode errar: pode ler mal o gráfico, marcar níveis que não servem ou tirar conclusões com poucos dados. Sempre revise a análise dela antes de decidir.',
          ],
        },
        {
          heading: 'Você decide e responde pelas suas operações',
          points: [
            'Cada ordem que você envia pelo Operar é decisão sua. O INDAB apenas a repassa à sua corretora pelo cTrader e nunca abre operações por conta própria.',
            'Os preços, a execução e o saldo são os da sua corretora e do cTrader. Pode haver slippage, atrasos, desconexões ou manutenção que afetem suas ordens.',
            'Antes de uma decisão importante, confira suas posições e seu saldo no cTrader ou com sua corretora.',
          ],
        },
      ],
    },
    {
      id: 'terms',
      title: 'Termos de uso',
      intro:
        'Ao usar o INDAB você aceita estas regras. Elas são curtas de propósito: se algo não estiver claro, pergunte a um administrador do INDAB.',
      sections: [
        {
          heading: 'O que é o INDAB',
          text: 'O INDAB é a plataforma da INDAB Academy para aprender trading e para que sua equipe use ferramentas como a prática, Fondeos, Operar e a IA do gráfico. Algumas ferramentas só abrem quando um administrador as ativa para você.',
        },
        {
          heading: 'Sua conta',
          points: [
            'Use seus dados reais e uma única conta por pessoa.',
            'Proteja sua senha e não compartilhe seu acesso. Se vir uma sessão que não reconhece, encerre-a pelo seu perfil e avise um administrador.',
          ],
        },
        {
          heading: 'Uso correto',
          points: [
            'Não tente ver nem alterar dados de outras pessoas, nem burlar os limites do app.',
            'Não automatize nem sobrecarregue o app, por exemplo com programas que façam pedidos sem parar.',
            'O material de estudo é só para quem está na academia: não o copie nem o compartilhe fora dela.',
          ],
        },
        {
          heading: 'Propriedade intelectual',
          points: [
            'O app INDAB, seu código, seu design e seus indicadores próprios pertencem a Cristhian Edwin Ortiz Mercado, que os oferece como contribuição social à comunidade INDAB Academy.',
            'A marca, os logos e o material de estudo da INDAB Academy pertencem à INDAB Academy e a seus autores.',
            'Você pode usar tudo isso só dentro do INDAB e para aprender. Não pode copiar, gravar, vender, publicar nem usar para criar um produto parecido.',
            'O que você envia (estratégias, fontes, notas, avaliações) continua sendo seu, e você nos autoriza a guardar e mostrar no app para prestar o serviço, incluindo a página pública se destacarmos sua avaliação.',
          ],
        },
        {
          heading: 'Suas contas de trading',
          points: [
            'No Operar e no Fondeos você só conecta suas próprias contas do cTrader, dando você mesmo a permissão na página do cTrader. Nunca conecte nem opere contas de outra pessoa.',
            'Cada operação é decisão e responsabilidade sua. Você pode desconectar o cTrader quando quiser, pelo INDAB ou pelo cTrader.',
          ],
        },
        {
          heading: 'O app pode falhar ou mudar',
          points: [
            'O INDAB está em desenvolvimento contínuo. Pode ter erros, mostrar dados atrasados ou parar de funcionar por um tempo, inclusive quando o cTrader, sua corretora ou o Google têm problemas ou manutenção.',
            'Podemos mudar, pausar ou remover funções a qualquer momento.',
          ],
        },
        {
          heading: 'Responsabilidade',
          text: 'O INDAB é oferecido como está. Na medida em que a lei permitir, o INDAB não responde por perdas de trading, por decisões tomadas com as informações do app nem por falhas de serviços de terceiros como o cTrader, sua corretora, o Google ou os provedores de IA.',
        },
        {
          heading: 'Suspensão',
          text: 'Se alguém usar mal o app ou colocar outras pessoas em risco, um administrador pode retirar o acesso dela a uma ferramenta ou à sua conta.',
        },
        {
          heading: 'Mudanças nestes textos',
          text: 'Se mudarmos o aviso de risco, estes termos ou a nota de privacidade, vamos pedir que você os aceite de novo na próxima vez que entrar.',
        },
      ],
    },
    {
      id: 'privacy',
      title: 'Nota de privacidade',
      intro: 'Quais dados o INDAB guarda, quem os vê e para quem são enviados.',
      sections: [
        {
          heading: 'O que guardamos',
          points: [
            'Sua conta: nome, e-mail, data de nascimento, WhatsApp se você informar, foto se você enviar, seu fuso horário e os navegadores em que sua sessão está aberta (navegador e sistema).',
            'Sua atividade na academia: práticas e suas operações, avaliações, formulários, notas dos seus mentores, avaliações de depoimento, notificações, e suas configurações e desenhos do gráfico.',
            'Fondeos: as contas que você registra, com seus saldos diários, notas, investidores e metas.',
            'cTrader, se você conectar: a permissão que o cTrader concede, guardada criptografada no servidor (ninguém consegue lê-la pelo app); a lista das suas contas do cTrader; e o que é sincronizado: saldos de fechamento, depósitos, saques e um resumo diário das operações. Cada ordem que você dá pelo Operar, inclusive as recusadas, fica em um registro usado para investigar falhas.',
            'IA: suas últimas 25 perguntas com as respostas, quantas perguntas você faz por dia e o texto das fontes que você adiciona em "Minha estratégia".',
            'Os erros do app que acontecem com você, para podermos corrigi-los.',
          ],
        },
        {
          heading: 'Quem vê',
          points: [
            'Os mentores e administradores do INDAB veem seu perfil e sua atividade na academia para acompanhar você.',
            'Suas contas do Fondeos só são vistas pelos mentores ou administradores com quem você as compartilha.',
            'Só você vê suas perguntas à IA. Só o administrador técnico do INDAB vê o registro de ordens do Operar.',
            'Se você escrever um depoimento e um administrador o destacar, ele aparece na página pública com o nome que você escolheu.',
            'Se você investe com a Eleva, seus dados de investimento são registrados pelos administradores e só eles e você os veem.',
          ],
        },
        {
          heading: 'Para quem são enviados',
          points: [
            'Google (Firebase e Google Cloud) hospeda o app e guarda os dados; o banco de dados fica em Santiago, no Chile. O Google reCAPTCHA protege o app contra abusos e, se você entrar com o Google, o Google confirma quem você é.',
            'cTrader (Spotware) e sua corretora: quando você conecta sua conta, o INDAB lê de lá seus dados de trading e envia as ordens que você dá.',
            'Provedores de IA: quando você usa a IA do gráfico, são enviados ao Google (Gemini), e ao Groq se o Gemini não responder, as velas e indicadores do intervalo, uma imagem pequena do gráfico (pode mostrar as linhas das suas ordens e posições), seus desenhos, sua pergunta e o texto das suas fontes de "Minha estratégia". Seu nome, seu e-mail e os dados da sua conta do cTrader não são enviados.',
            'O Gemini é usado no plano gratuito, em que o Google pode usar o que recebe para melhorar seus produtos. Não coloque dados pessoais nas suas perguntas nem nas suas fontes.',
            'Algumas páginas carregam dados de terceiros direto no seu navegador: a Binance para os preços da prática e o TradingView para o calendário econômico.',
          ],
        },
        {
          heading: 'Suas opções',
          points: [
            'Você pode corrigir seus dados e sua foto no seu perfil, e encerrar a sessão de outros navegadores.',
            'Você pode apagar suas perguntas à IA e suas fontes de "Minha estratégia".',
            'Você pode retirar o acesso do INDAB ao cTrader quando quiser, pelo Operar ou pelo Fondeos, e a permissão guardada é apagada. Também pode retirá-lo pelo cTrader.',
            'Para apagar sua conta ou pedir uma cópia dos seus dados, peça a um administrador do INDAB.',
          ],
        },
      ],
    },
  ],
};

export const LEGAL_TEXTS: Record<Language, LegalTexts> = {
  'es-419': es,
  'en-US': en,
  'pt-BR': pt,
};
