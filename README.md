# Radar · Plataforma de vagas

Radar é um espaço pessoal para organizar uma busca de emprego. O projeto começa com perfil, vagas e candidaturas vazios.

- Cadastre vagas pelo link original e busque por cargo, empresa e palavra-chave.
- Compare as competências do perfil com os requisitos informados para cada vaga.
- Organize candidaturas em quatro etapas, com anotações e movimentação pelo quadro.
- Revise o conteúdo do currículo e exporte um PDF com texto selecionável. O Radar lê o arquivo antes do download e confirma o conteúdo, a ordem e a coluna.
- Ative a busca na Gupy com os filtros de cargo, cidade, modalidade, senioridade e aderência.

A busca automática consulta o [MCP oficial da Gupy para candidatos](https://candidatos.gupy.io/ia-para-pessoas-candidatas) e mostra o link da publicação original. Em Meus alertas, adicione os cargos e clique em **Buscar na Gupy agora** para consultar os filtros preenchidos. Para receber alertas automáticos, ative os alertas e salve as preferências. A aderência mínima é aplicada aos alertas. O Radar envia os termos de cargo e os filtros de cidade e modalidade à fonte. A comparação com as competências acontece no servidor do Radar. Vagas de outras fontes podem ser adicionadas pelo link.

No ambiente hospedado, a tarefa vinculada ao Site pode acionar `POST /api/discovery/scheduled` usando a conexão privada do Sites. A busca guarda os resultados por conta, evita alertas repetidos e preserva a última consulta concluída se a Gupy estiver indisponível.

## Executar localmente

Requer Node.js 22.13 ou superior.

~~~sh
npm ci
npm start
~~~

Acesse http://127.0.0.1:4173. O servidor local escuta somente nesse endereço e guarda os dados em SQLite no diretório ignorado `.radar-local/`.

## Geração e verificação do currículo

Em **Preparar currículo → Adaptar com ChatGPT**, edite as instruções e monte um prompt com o perfil profissional e a vaga. Você pode salvar as instruções como padrão. Copie o prompt para o ChatGPT e cole a resposta no Radar para revisar, salvar e exportar. O Radar confere se a resposta corresponde à vaga, se os requisitos citam trechos do anúncio e se as atividades adaptadas e competências apontam para fontes do perfil. O diagnóstico separa requisitos obrigatórios e desejáveis e calcula uma estimativa de aderência (não uma pontuação oficial ATS). Revise as atividades lado a lado com as fontes e confirme os fatos antes de salvar. As atividades adaptadas aparecem na prévia e no PDF, sem alterar o perfil. O histórico guarda até dez versões anteriores por vaga. Esse fluxo dispensa uma credencial de API. Respostas do formato anterior ainda podem ser importadas, sem diagnóstico.

Com a credencial `OPENAI_API_KEY` configurada no servidor, **Gerar com Sol 6.2** pede uma sugestão ao `gpt-6.2-sol` com esforço `xhigh`. O Radar usa a descrição da vaga e os dados profissionais cadastrados para sugerir um resumo e priorizar experiências e competências. Revise a sugestão antes de salvar uma versão.

Como alternativa, configure `AI_GATEWAY_API_KEY` como segredo na hospedagem. Quando apenas essa chave estiver disponível, o Radar usa o mesmo modelo pelo Vercel AI Gateway, com encaminhamento restrito à OpenAI e retenção de dados desativada na solicitação. [Documentação do Vercel AI Gateway](https://vercel.com/docs/ai-gateway/security-and-compliance/zdr)

A aba Inteligência de mercado agrega os requisitos dos diagnósticos importados das vagas ativas e monta um prompt comparativo para até 20 oportunidades recentes. A busca automática preserva até 9.000 caracteres por descrição; quando necessário, complemente a descrição em Currículos (até 30.000 caracteres). Vagas sem diagnóstico não exibem porcentagem e continuam chegando aos alertas; a aderência mínima filtra somente vagas avaliadas.

Cada geração inclui regras de adaptação factual, priorização de termos comprovados e formatação simples. [Guia de currículos de Harvard](https://careerservices.fas.harvard.edu/resources/create-a-strong-resume/) · [Leitura de currículos no Greenhouse](https://support.greenhouse.io/hc/en-us/articles/200989175-Unsuccessful-resume-parse)

O verificador extrai o texto do PDF gerado com PDF.js. Ele compara o conteúdo na ordem esperada e confere o alinhamento e os limites de página. O resultado na tela se aplica ao arquivo exportado.

## Código e hospedagem

- `web/` contém as telas, a lógica do navegador e os arquivos visuais.
- `server/worker.js` contém a API do espaço pessoal e serve os arquivos do site.
- `drizzle/` contém a migração do banco.
- `npm run build` gera o Worker de produção em `dist/server/index.js`.

Na hospedagem, o Worker usa o banco D1 no binding `DB`. A plataforma de hospedagem protege o acesso com login do ChatGPT e fornece ao Worker o identificador da pessoa autenticada. O banco mantém perfis, vagas e candidaturas separados por conta. A migração deve ser aplicada antes de iniciar o Worker.

O visual segue as sete telas do Radar no Figma, com tipografia Inter e a identidade em verde escuro.
