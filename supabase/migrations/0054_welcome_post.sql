-- Welcome post (7 Dec 2026): what the intranet is, first steps, what's in it, departments' own tools and
-- what to do when something is wrong, in Portuguese, English and Spanish. news.translation_key ties the
-- versions together: the feed and the home page show each reader the one in their language.
-- Important and featured (the home page banner), by Anna Miguel.

begin;

alter table public.news add column if not exists translation_key text check (length(translation_key) <= 80);
create unique index if not exists news_translation_idx on public.news (translation_key, language) where translation_key is not null;

insert into public.news (translation_key, language, title, body, priority, featured, must_read, author_id)
select v.k, v.lang, v.title, v.body, 'important', true, false,
       (select user_id from public.people where id = 'da6704ac-6955-51e3-81ed-45f56d5c66d4')
from (values
  ($q$intranet.welcome$q$, $q$pt$q$, $q$Bem-vindos à Intranet GMX: o que tem aqui e como usar$q$, $q$Esta é a casa digital do GMX Group: um só lugar para Maximo, Lumber Plus, US4, Builder Express e Global LBM, organizado por departamento. Notícias, pessoas, ferramentas e pedidos ficam todos aqui.

PRIMEIROS PASSOS
1. Entre com o Google usando o seu e-mail da empresa (a Global LBM entra com um código por e-mail).
2. Responda o questionário de boas-vindas (uns 2 minutos). Se aparecer "É você no organograma?", escolha o seu nome. Em "superior direto", indique a pessoa a quem você responde no dia a dia.
3. Complete o seu perfil em "Meu perfil": foto, telefone, idiomas e habilidades.

O QUE TEM AQUI
• Início: notícias, quem está fora hoje, aniversários e reconhecimentos.
• Notícias: comunicados da empresa e dos departamentos. Os críticos ficam no topo até você confirmar a leitura.
• Pessoas: diretório e organograma. Descubra quem faz o quê e quem responde a quem.
• Departamentos: as ferramentas, documentos, playbooks e perguntas frequentes de cada equipe.
• Marcas: sites, redes sociais e contatos de cada empresa do grupo.
• Calendário e Feriados e ausências: feriados e horários de cada escritório, e quem está fora.
• Conhecimento: pílulas, sessões ao vivo e vídeos. Peça uma sessão sobre o que quiser aprender.
• Integração: a trilha de quem está chegando.
• Solicitações: viagens, despesas (Ramp), fornecedores e indicação de candidatos.
• Ajuda e FAQ: respostas para as dúvidas mais comuns.
Dica: a busca no topo encontra ferramentas, pessoas e páginas, e o ícone do globo muda o idioma (português, inglês ou espanhol).

AS FERRAMENTAS DE CADA DEPARTAMENTO
A ideia é que cada departamento monte a sua própria página. Os editores clicam em "Adicionar uma ferramenta" e escolhem:
• Vincular uma ferramenta: ela já está online (planilha, dashboard, site).
• Enviar uma ferramenta HTML: vocês criaram em um arquivo .html (por exemplo, com o Claude) e ela roda aqui dentro.
• Pedir para integrarmos: quando a ferramenta precisa de dados da intranet (pessoas, aprovações, HubSpot, Ramp…). Você descreve, o time constrói e você recebe um e-mail a cada passo.
Os editores são pessoas do próprio departamento, escolhidas pelos diretores, C-levels, sócios e administradores.

SE ALGO ESTIVER ERRADO
• Cargo ou superior errado no organograma: em Pessoas, use "Solicitar mudança do meu cargo". Um administrador revisa e corrige.
• Não consegue entrar ou aparece "fale com o RH": confira se usou o e-mail da empresa e fale com o RH.
• Tem mais de um e-mail da empresa: você continua com uma conta só. Se os nomes dos e-mails forem diferentes (ex.: ana@lumberplus.com e ana.silva@gmxgroup.com), peça ao RH para adicionar o outro.
• Algo não funciona ou você tem uma sugestão: fale com o time da intranet (Anna Miguel) e mande um print da tela.

A intranet fica melhor com o uso: quanto mais completos os perfis e as páginas dos departamentos, mais útil ela é para todos. Bem-vindos!$q$),
  ($q$intranet.welcome$q$, $q$en$q$, $q$Welcome to the GMX Intranet: what's here and how to use it$q$, $q$This is GMX Group's digital home: one place for Maximo, Lumber Plus, US4, Builder Express and Global LBM, organized by department. News, people, tools and requests all live here.

FIRST STEPS
1. Sign in with Google using your company email (Global LBM signs in with a code sent by email).
2. Answer the welcome questionnaire (about 2 minutes). If you see "Is this you in the org chart?", pick your name. For "direct superior", choose the person you report to day to day.
3. Complete "My profile": photo, phone, languages and skills.

WHAT'S HERE
• Home: news, who's out today, birthdays and kudos.
• News: company and department announcements. Critical ones stay at the top until you confirm you've read them.
• People: directory and org chart. See who does what and who reports to whom.
• Departments: each team's tools, documents, playbooks and FAQs.
• Brands: websites, social media and contacts for every company in the group.
• Calendar and Holidays & absences: each office's holidays and opening hours, and who's out.
• Knowledge: quick pills, live sessions and videos. Ask for a session on anything you'd like to learn.
• Onboarding: the path for new joiners.
• Requests: travel, expenses (Ramp), vendors and candidate referrals.
• Help & FAQ: answers to the most common questions.
Tip: the search at the top finds tools, people and pages, and the globe icon changes the language (Portuguese, English or Spanish).

EACH DEPARTMENT'S TOOLS
The idea is that every department builds its own page. Editors click "Add a tool" and choose:
• Link a tool: it's already online (spreadsheet, dashboard, website).
• Upload an HTML tool: you built it as one .html file (for example with Claude) and it runs right here.
• Ask us to build it in: when the tool needs intranet data (people, approvals, HubSpot, Ramp…). You describe it, the team builds it and you get an email at every step.
Editors are people on the department, chosen by its directors, the C-levels, the partners and the admins.

IF SOMETHING IS WRONG
• Wrong position or superior on the org chart: in People, use "Request to change my position". An admin reviews and fixes it.
• You can't sign in, or you see "contact HR": check you used your company email, then talk to HR.
• You have more than one company email: you still have one account. If the email names differ (e.g. ana@lumberplus.com and ana.silva@gmxgroup.com), ask HR to add the other one.
• Something doesn't work or you have an idea: talk to the intranet team (Anna Miguel) and send a screenshot.

The intranet gets better the more we use it: the more complete our profiles and department pages, the more useful it is for everyone. Welcome!$q$),
  ($q$intranet.welcome$q$, $q$es$q$, $q$Bienvenidos a la Intranet GMX: qué hay y cómo usarla$q$, $q$Esta es la casa digital de GMX Group: un solo lugar para Maximo, Lumber Plus, US4, Builder Express y Global LBM, organizado por departamento. Noticias, personas, herramientas y solicitudes están todas aquí.

PRIMEROS PASOS
1. Ingresa con Google usando tu correo de la empresa (Global LBM ingresa con un código por correo).
2. Responde el cuestionario de bienvenida (unos 2 minutos). Si aparece "¿Eres tú en el organigrama?", elige tu nombre. En "superior directo", indica la persona a la que reportas en el día a día.
3. Completa "Mi perfil": foto, teléfono, idiomas y habilidades.

QUÉ HAY AQUÍ
• Inicio: noticias, quién está ausente hoy, cumpleaños y reconocimientos.
• Noticias: comunicados de la empresa y de los departamentos. Los críticos quedan arriba hasta que confirmes que los leíste.
• Personas: directorio y organigrama. Descubre quién hace qué y quién reporta a quién.
• Departamentos: las herramientas, documentos, playbooks y preguntas frecuentes de cada equipo.
• Marcas: sitios, redes sociales y contactos de cada empresa del grupo.
• Calendario y Feriados y ausencias: los feriados y horarios de cada oficina, y quién está ausente.
• Conocimiento: píldoras, sesiones en vivo y videos. Pide una sesión sobre lo que quieras aprender.
• Bienvenida: el recorrido para quien recién llega.
• Solicitudes: viajes, gastos (Ramp), proveedores y recomendación de candidatos.
• Ayuda y FAQ: respuestas a las dudas más comunes.
Consejo: la búsqueda de arriba encuentra herramientas, personas y páginas, y el ícono del globo cambia el idioma (portugués, inglés o español).

LAS HERRAMIENTAS DE CADA DEPARTAMENTO
La idea es que cada departamento arme su propia página. Los editores hacen clic en "Agregar una herramienta" y eligen:
• Enlazar una herramienta: ya está en línea (planilla, dashboard, sitio).
• Subir una herramienta HTML: la hicieron en un archivo .html (por ejemplo, con Claude) y funciona aquí dentro.
• Pedirnos que la integremos: cuando la herramienta necesita datos de la intranet (personas, aprobaciones, HubSpot, Ramp…). Tú la describes, el equipo la construye y recibes un correo en cada paso.
Los editores son personas del propio departamento, elegidas por sus directores, los C-levels, los socios y los administradores.

SI ALGO ESTÁ MAL
• Cargo o superior equivocado en el organigrama: en Personas, usa "Solicitar cambio de mi cargo". Un administrador lo revisa y lo corrige.
• No puedes ingresar o aparece "contacta a RR. HH.": revisa que usaste el correo de la empresa y habla con RR. HH.
• Tienes más de un correo de la empresa: sigues con una sola cuenta. Si los nombres de los correos son distintos (p. ej. ana@lumberplus.com y ana.silva@gmxgroup.com), pide a RR. HH. que agregue el otro.
• Algo no funciona o tienes una idea: habla con el equipo de la intranet (Anna Miguel) y envía una captura de pantalla.

La intranet mejora con el uso: cuanto más completos estén los perfiles y las páginas de los departamentos, más útil es para todos. ¡Bienvenidos!$q$)
) v(k, lang, title, body)
on conflict do nothing;

notify pgrst, 'reload schema';

commit;
