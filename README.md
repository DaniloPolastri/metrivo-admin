# Metrivo Admin

Painel privado para o responsável pela venda. O cadastro libera Drop, Prep ou os dois. Cada fornecedor continua responsável por sua equipe e seus clientes.

[Fornecedores](docs/lista.png) · [Cadastro](docs/novo.png) · [Celular](docs/celular.png) · [Entrada](docs/login.png)

## Acesso e operação

1. Entre com o e-mail administrativo, a senha e o código de seis dígitos do autenticador. A sessão dura 30 minutos. O código aceito não pode ser reutilizado. Após dez tentativas no intervalo de dez minutos, aguarde o fim do intervalo.
2. Em **Novo fornecedor**, informe nome, e-mail e produtos. Copie o link individual e entregue ao destinatário por um canal privado verificado. Não há envio automático. O link dura 24 horas, só aparece ao ser gerado e é consumido ao salvar a senha. O fornecedor passa a entrar em https://hub.metrivo.com.br.
3. Clique na linha para alterar o cadastro. Salvar encerra as sessões do fornecedor. Trocar o e-mail ou gerar outro link invalida também a senha e o convite anteriores. A entrega do novo link é manual.
4. Bloquear interrompe o acesso à operação, inclusive o uso dos produtos pelos usuários vinculados. Os cadastros individuais continuam intactos. Desbloquear preserva os produtos e gera novo convite se a conta aguardava senha. Os processos de estoque, cobrança e conciliação em segundo plano não são cancelados pelo bloqueio.
5. Excluir exige digitar o e-mail. A exclusão é lógica, desabilita os produtos, inutiliza a senha, revoga a sessão e libera o e-mail. O registro histórico fica vinculado ao identificador original. Um novo cadastro com o mesmo e-mail não herda os dados anteriores. O painel não restaura contas excluídas.

Em **Configurações → Segurança**, altere a senha ou o e-mail, troque o autenticador e encerre as sessões. Confirme com a senha atual e um código ainda não usado. Se acabou de entrar, aguarde o próximo código. A troca do autenticador só é concluída após validar um código do novo dispositivo. Mudanças de segurança e a opção de encerrar sessões exigem um novo login. O histórico mostra os últimos 50 eventos administrativos de acesso e segurança.

## PostgreSQL compartilhado

| Schema | Responsabilidade |
| --- | --- |
| `admin` | Conta administrativa, sessões, limite de tentativas, autenticador, convites, histórico e interface de acesso restrita aos fornecedores |
| `drop` | Perfil e credencial compartilhados, sessões de fornecedor e autorização do Drop |
| `prep` | Autorização do Prep e modelos de preço |
| `hub` | Passagens de uso único entre os painéis |

O schema administrativo não duplica credenciais dos fornecedores. O login do administrador é independente do Hub. O painel mostra os 200 eventos mais recentes. O histórico não armazena links ou senhas.

## Implantação no Railway

1. Antes de atualizar, faça backup do banco e valide a sequência em uma base de teste. Aplique `npm run db:migrate` no Drop até a migração 033, incluindo a base de demonstração se configurada. Os fornecedores existentes mantêm o Drop. Aplique as migrações do Prep. Publique as versões correspondentes de Hub, Drop e Prep antes de liberar o Admin.
2. Com Node 24, rode `npm ci` neste repositório. Usando a conexão do proprietário do banco em um ambiente de migração, execute `npm run db:migrate` e depois `psql -v ON_ERROR_STOP=1 -f scripts/permissoes.sql` com PGHOST, PGDATABASE, PGUSER e autenticação configurados para a mesma base. O script cria o grupo sem login `metrivo_admin_runtime`.
3. Crie um login PostgreSQL dedicado e sem outros privilégios. Em psql, execute `CREATE ROLE metrivo_admin_web LOGIN IN ROLE metrivo_admin_runtime;` e use `\password metrivo_admin_web` para definir uma senha exclusiva sem gravá-la no histórico. Use somente essa conexão privada em `DATABASE_URL` no serviço web. Preserve a separação dos usuários do banco. Serviços com credenciais de proprietário ou superusuário podem ler outros schemas.
4. Em um terminal interativo privado, execute `npm run admin` uma vez. Guarde a senha gerada no gerenciador e cadastre a chave no autenticador TOTP (SHA1, 6 dígitos, 30 segundos). Configure `ADMIN_ENCRYPTION_KEY` como segredo permanente do serviço. Na primeira inicialização com a tabela `admin.conta` vazia, o serviço importa `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH` e `ADMIN_TOTP_SECRET`. Depois desse passo a conta fica no PostgreSQL e essas três variáveis podem ser removidas. Guarde a chave de criptografia junto à estratégia de recuperação dos backups. Atualizar as variáveis de instalação não redefine uma conta existente.
5. Crie **Admin-metrivo** no projeto Metrivo a partir do repositório metrivo-admin. Configure `ADMIN_URL=https://admin.metrivo.com.br`, `HUB_URL=https://hub.metrivo.com.br`, o domínio personalizado e os registros fornecidos pelo Railway. Inicie com `npm start` e verifique `/health`. Use HTTPS e preserve o cabeçalho Origin. O link público usa `/ativar`, os recursos estáticos e `POST /api/ativar`. Restrições adicionais de rede para acesso administrativo devem preservar essas rotas.
6. Teste um convite e a revogação. Para reverter, desative primeiro o Admin e mantenha as verificações de acesso dos produtos enquanto houver fornecedores com acesso parcial. Não remova as colunas de autorização.

## Desenvolvimento

Copie `.env.example` para `.env.local` e use origens locais, por exemplo `http://127.0.0.1:3060` e `http://127.0.0.1:3040`. Use uma base isolada com as migrações dos três serviços. Rode `npm start`. Para `npm test`, defina `TEST_DATABASE_URL` em `.env.test` apontando para uma base descartável migrada com “test” no nome. O teste usa o proprietário para montar os dados e desfaz a transação ao final.

Identidade visual do Metrivo Prep e Hub, com a fonte Geist e o método [Unslop de Damir Sokolovsky](https://github.com/heydamir/unslop), CC BY 4.0.
