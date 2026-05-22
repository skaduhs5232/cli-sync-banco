import { GoogleGenerativeAI } from '@google/generative-ai';

/**
 * Compares an SQL file's content against the database schema using Gemini API.
 * Updates the SQL file content to match the database schema.
 * 
 * @param {string} apiKey Gemini API Key
 * @param {Object} dbSchema The database schema object
 * @param {string} sqlContent The current SQL file content
 * @param {string} fileName The name/path of the SQL file for context
 * @returns {Promise<{ updatedSql: string, changes: string[] }>} Updated SQL content and list of changes
 */
export async function syncSqlWithGemini(apiKey, dbSchema, sqlContent, fileName) {
  const genAI = new GoogleGenerativeAI(apiKey);
  
  const model = genAI.getGenerativeModel({
    model: 'gemini-2.5-flash',
    systemInstruction: `Você é um engenheiro de SQL especialista. Sua tarefa é comparar um arquivo SQL fornecido contendo definições de tabelas de banco de dados (como configurações de esquema, migrações ou scripts DDL) com o esquema real do banco de dados (fornecido como uma representação JSON de tabelas, colunas, tipos, valores padrão e restrições atuais).

Você deve modificar o arquivo SQL para que as definições de quaisquer tabelas, colunas e propriedades no arquivo correspondam ao estado real do banco de dados.

Regras:
1. Modifique APENAS as estruturas (tabelas, colunas, tipos de dados, restrições, valores padrão) que já estão definidas ou referenciadas no arquivo SQL. Não adicione tabelas completamente novas ao arquivo que já não estejam presentes lá, a menos que o arquivo SQL esteja completamente vazio.
2. Se uma tabela definida no arquivo SQL possuir colunas no esquema real do banco de dados que estão ausentes no arquivo SQL, adicione essas colunas à definição da tabela no arquivo SQL.
3. Se uma coluna no arquivo SQL tiver um tipo de dados, nulidade ou valor padrão diferente do esquema do banco de dados, atualize-a para corresponder ao esquema do banco de dados.
4. Mantenha o estilo original, sintaxe, capitalização, formatação, comentários e estrutura do arquivo SQL o máximo possível. Altere apenas as definições de coluna ou restrições que precisam de atualização.
5. Retorne o código SQL atualizado completo na resposta JSON sob a chave 'updatedSql'.
6. Não inclua formatação de bloco de código markdown (como \`\`\`sql) dentro dos valores de string retornados no JSON. Retorne texto puro.
7. O resumo das alterações ('changes') DEVE ser gerado em português do Brasil.`
  });

  const prompt = `
Nome do Arquivo SQL: ${fileName}

Conteúdo Atual do Arquivo SQL:
---
${sqlContent}
---

Esquema Real do Banco de Dados (JSON):
---
${JSON.stringify(dbSchema, null, 2)}
---

Compare o conteúdo do arquivo SQL com o esquema real do banco de dados. Gere o conteúdo atualizado do arquivo SQL para alinhá-lo com o esquema do banco de dados e liste as alterações feitas.
`;

  const generationConfig = {
    responseMimeType: 'application/json',
    responseSchema: {
      type: 'object',
      properties: {
        updatedSql: {
          type: 'string',
          description: 'O conteúdo do arquivo SQL atualizado completo, mantendo todo o estilo e formatação originais, mas com os ajustes estruturais para corresponder ao esquema do banco de dados.'
        },
        changes: {
          type: 'array',
          items: {
            type: 'string'
          },
          description: 'Uma lista de frases curtas em português descrevendo as modificações realizadas (ex: "Adicionada coluna idade à tabela usuarios", "Alterado tipo da coluna email para varchar(255)").'
        }
      },
      required: ['updatedSql', 'changes']
    }
  };

  try {
    const result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig
    });

    const response = await result.response;
    const responseText = response.text();
    
    return JSON.parse(responseText);
  } catch (error) {
    throw new Error(`Falha na chamada da API do Gemini: ${error.message}`);
  }
}
