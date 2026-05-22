#!/usr/bin/env node

import { Command } from 'commander';
import inquirer from 'inquirer';
import ora from 'ora';
import chalk from 'chalk';
import fs from 'fs';
import path from 'path';

import { getConfig, saveConfig } from '../lib/config.js';
import { fetchSchema } from '../lib/db.js';
import { syncSqlWithGemini } from '../lib/gemini.js';
import { printDiff } from '../lib/diff.js';

const program = new Command();

program
  .name('banco-sync-cli')
  .description('Ferramenta CLI para sincronizar arquivos SQL com a estrutura do banco usando a API do Gemini')
  .version('1.0.0', '-V, --version', 'Exibe a versão atual')
  .helpOption('-h, --help', 'Exibe a ajuda do comando')
  .addHelpCommand('help [comando]', 'Exibe a ajuda do comando');

// Login Command
program
  .command('login')
  .description('Configura as credenciais do banco PostgreSQL, a chave de API do Gemini e a pasta de arquivos SQL')
  .option('--host <host>', 'Host/IP do banco de dados')
  .option('--port <port>', 'Porta do banco de dados')
  .option('--user <user>', 'Usuário do banco de dados')
  .option('--password <password>', 'Senha do banco de dados')
  .option('--database <database>', 'Nome do banco de dados')
  .option('--schema <schema>', 'Schema do banco de dados (padrão: public)')
  .option('--ssl', 'Habilitar conexão SSL (rejectUnauthorized=false)')
  .option('--gemini-api-key <key>', 'Chave de API do Gemini')
  .option('--sql-folder <folder>', 'Caminho da pasta com os arquivos SQL')
  .action(async (options) => {
    console.log(chalk.bold.cyan('\n--- Configurar banco-sync-cli (PostgreSQL) ---\n'));

    const currentConfig = getConfig() || {};
    const currentDb = currentConfig.dbConfig || {};

    const host = options.host || currentDb.host;
    const port = options.port || currentDb.port;
    const user = options.user || currentDb.user;
    const password = options.password || currentDb.password;
    const database = options.database || currentDb.database;
    const schema = options.schema || currentDb.schema;
    const ssl = options.ssl !== undefined ? options.ssl : currentDb.ssl;
    const geminiApiKey = options.geminiApiKey || currentConfig.geminiApiKey;
    const sqlFolder = options.sqlFolder || currentConfig.sqlFolder;

    const hasRequiredOptions = 
      host &&
      port &&
      user &&
      password !== undefined &&
      database &&
      geminiApiKey &&
      sqlFolder;

    let projectConfig;

    if (hasRequiredOptions) {
      console.log(chalk.gray('Configuração fornecida via opções de linha de comando. Ignorando prompts interativos.'));
      const resolved = path.resolve(process.cwd(), sqlFolder);
      if (!fs.existsSync(resolved)) {
        console.error(chalk.red(`\nO diretório não existe: ${resolved}`));
        process.exit(1);
      }

      projectConfig = {
        dbType: 'postgres',
        dbConfig: {
          host,
          port: parseInt(port, 10),
          user,
          password,
          database,
          schema: schema || 'public',
          ssl: !!ssl
        },
        geminiApiKey,
        sqlFolder
      };
    } else {
      try {
        const answers = await inquirer.prompt([
          {
            type: 'input',
            name: 'host',
            message: 'Host do banco de dados:',
            default: () => host || 'localhost'
          },
          {
            type: 'input',
            name: 'port',
            message: 'Porta do banco de dados:',
            default: () => port?.toString() || '5432'
          },
          {
            type: 'input',
            name: 'user',
            message: 'Usuário do banco de dados:',
            default: () => user || 'postgres'
          },
          {
            type: 'password',
            name: 'password',
            message: 'Senha do banco de dados:',
            mask: '*',
            default: password || ''
          },
          {
            type: 'input',
            name: 'database',
            message: 'Nome do banco de dados:',
            default: database || '',
            validate: input => input.trim() !== '' ? true : 'O nome do banco de dados é obrigatório'
          },
          {
            type: 'input',
            name: 'schema',
            message: 'Schema do banco de dados:',
            default: schema || 'public'
          },
          {
            type: 'confirm',
            name: 'ssl',
            message: 'Habilitar SSL (rejectUnauthorized=false)?',
            default: ssl || false
          },
          {
            type: 'password',
            name: 'geminiApiKey',
            message: 'Chave de API do Gemini:',
            mask: '*',
            default: geminiApiKey || '',
            validate: input => input.trim() !== '' ? true : 'A chave de API do Gemini é obrigatória'
          },
          {
            type: 'input',
            name: 'sqlFolder',
            message: 'Caminho da pasta com os arquivos SQL:',
            default: sqlFolder || './',
            validate: input => {
              const resolved = path.resolve(process.cwd(), input);
              if (!fs.existsSync(resolved)) {
                return `O diretório não existe: ${resolved}`;
              }
              if (!fs.statSync(resolved).isDirectory()) {
                return `O caminho não é um diretório: ${resolved}`;
              }
              return true;
            }
          }
        ]);

        projectConfig = {
          dbType: 'postgres',
          dbConfig: {
            host: answers.host,
            port: parseInt(answers.port, 10),
            user: answers.user,
            password: answers.password,
            database: answers.database,
            schema: answers.schema || 'public',
            ssl: answers.ssl || false
          },
          geminiApiKey: answers.geminiApiKey,
          sqlFolder: answers.sqlFolder
        };
      } catch (error) {
        console.error(chalk.red('\nFalha nos prompts de configuração:'), error.message);
        return;
      }
    }

    try {
      saveConfig(projectConfig);
      console.log(chalk.bold.green('\nConfiguração salva com sucesso!\n'));
    } catch (error) {
      console.error(chalk.red('\nFalha ao salvar a configuração:'), error.message);
    }
  });

// Sync Command
program
  .command('sync')
  .description('Sincroniza arquivo(s) SQL com a estrutura atual do banco de dados')
  .action(async () => {
    const config = getConfig();
    if (!config) {
      console.log(chalk.bold.red('\nNenhuma configuração encontrada para esta pasta.'));
      console.log(`Por favor, execute o comando de login primeiro:\n  ${chalk.cyan('npx banco-sync-cli login')}\n`);
      process.exit(1);
    }

    const absoluteSqlFolder = path.resolve(process.cwd(), config.sqlFolder);
    if (!fs.existsSync(absoluteSqlFolder)) {
      console.error(chalk.red(`\nPasta de arquivos SQL não encontrada em: ${absoluteSqlFolder}`));
      process.exit(1);
    }

    // Get all SQL files in the directory
    let sqlFiles = [];
    try {
      sqlFiles = fs.readdirSync(absoluteSqlFolder)
        .filter(file => file.toLowerCase().endsWith('.sql'));
    } catch (err) {
      console.error(chalk.red(`\nErro ao ler o diretório: ${err.message}`));
      process.exit(1);
    }

    if (sqlFiles.length === 0) {
      console.log(chalk.yellow(`\nNenhum arquivo .sql encontrado na pasta: ${absoluteSqlFolder}\n`));
      process.exit(0);
    }

    try {
      // 1. Ask what to sync
      const { syncScope } = await inquirer.prompt([
        {
          type: 'list',
          name: 'syncScope',
          message: 'O que você deseja sincronizar?',
          choices: [
            { name: 'Todos os arquivos SQL da pasta', value: 'all' },
            { name: 'Selecionar um arquivo SQL específico', value: 'single' }
          ]
        }
      ]);

      let filesToSync = [];
      if (syncScope === 'all') {
        filesToSync = sqlFiles;
      } else {
        const { selectedFile } = await inquirer.prompt([
          {
            type: 'list',
            name: 'selectedFile',
            message: 'Selecione o arquivo SQL para sincronizar:',
            choices: sqlFiles
          }
        ]);
        filesToSync = [selectedFile];
      }

      // 2. Connect to database and fetch schema
      const dbSpinner = ora('Conectando ao banco de dados e obtendo estrutura...').start();
      let schema;
      try {
        schema = await fetchSchema(config.dbType, config.dbConfig);
        dbSpinner.succeed('Estrutura do banco de dados obtida com sucesso!');
      } catch (err) {
        dbSpinner.fail(`Falha ao obter estrutura do banco de dados: ${err.message}`);
        process.exit(1);
      }

      // 3. Process each file
      for (const fileName of filesToSync) {
        const filePath = path.join(absoluteSqlFolder, fileName);
        const originalContent = fs.readFileSync(filePath, 'utf-8');

        const geminiSpinner = ora(`Analisando e comparando ${chalk.bold(fileName)} com o Gemini...`).start();
        
        try {
          const result = await syncSqlWithGemini(
            config.geminiApiKey,
            schema,
            originalContent,
            fileName
          );

          geminiSpinner.succeed(`Análise concluída para ${fileName}`);

          const { updatedSql, changes } = result;

          // 4. Print visual diff
          const hasChanges = printDiff(fileName, originalContent, updatedSql);

          if (!hasChanges) {
            continue;
          }

          // Print changes summary
          console.log(chalk.bold('Resumo das alterações propostas:'));
          changes.forEach(change => console.log(` - ${change}`));
          console.log();

          // 5. Ask to apply changes
          const { confirmSave } = await inquirer.prompt([
            {
              type: 'confirm',
              name: 'confirmSave',
              message: `Deseja aplicar estas alterações no arquivo ${chalk.cyan(fileName)}?`,
              default: true
            }
          ]);

          if (confirmSave) {
            fs.writeFileSync(filePath, updatedSql, 'utf-8');
            console.log(chalk.green(`\nAlterações salvas com sucesso em ${fileName}!\n`));
          } else {
            console.log(chalk.yellow(`\nAlterações ignoradas para ${fileName}.\n`));
          }

        } catch (err) {
          geminiSpinner.fail(`Falha ao sincronizar ${fileName}: ${err.message}`);
          console.error(err);
        }
      }

      console.log(chalk.bold.green('Processo de sincronização concluído!\n'));

    } catch (err) {
      console.error(chalk.red('\nO comando de sincronização falhou:'), err.message);
    }
  });

program.parse(process.argv);
