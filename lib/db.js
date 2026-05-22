import pg from 'pg';
import mysql from 'mysql2/promise';

/**
 * Fetches the database schema and returns it in a structured JSON format.
 * @param {string} dbType 'postgres' or 'mysql'
 * @param {Object} config Database connection credentials
 * @returns {Promise<Object>} Unified schema description
 */
export async function fetchSchema(dbType, config) {
  if (dbType === 'postgres') {
    return fetchPostgresSchema(config);
  } else if (dbType === 'mysql') {
    return fetchMysqlSchema(config);
  } else {
    throw new Error(`Tipo de banco de dados não suportado: ${dbType}`);
  }
}

/**
 * Connects to PostgreSQL and retrieves the schema.
 */
async function fetchPostgresSchema(config) {
  const client = new pg.Client({
    host: config.host,
    port: parseInt(config.port, 10) || 5432,
    user: config.user,
    password: config.password,
    database: config.database,
    // Add SSL support if needed, defaulting to rejectUnauthorized false for local dev/flexible environments
    ssl: config.ssl ? { rejectUnauthorized: false } : false
  });

  try {
    await client.connect();

    // 1. Get columns and details
    const columnsQuery = `
      SELECT 
        table_name, 
        column_name, 
        data_type, 
        is_nullable, 
        column_default,
        character_maximum_length
      FROM 
        information_schema.columns 
      WHERE 
        table_schema = $1
      ORDER BY 
        table_name, ordinal_position;
    `;
    const colsResult = await client.query(columnsQuery, [config.schema || 'public']);

    // 2. Get primary keys
    const pkQuery = `
      SELECT
        tc.table_name, 
        kcu.column_name
      FROM 
        information_schema.table_constraints AS tc 
        JOIN information_schema.key_column_usage AS kcu
          ON tc.constraint_name = kcu.constraint_name
          AND tc.table_schema = kcu.table_schema
      WHERE 
        tc.table_schema = $1 
        AND tc.constraint_type = 'PRIMARY KEY';
    `;
    const pkResult = await client.query(pkQuery, [config.schema || 'public']);

    // Create a set of primary keys for lookup "tableName.columnName"
    const primaryKeys = new Set(
      pkResult.rows.map(row => `${row.table_name}.${row.column_name}`)
    );

    // Structure the result
    const schema = { tables: {} };
    for (const col of colsResult.rows) {
      const { table_name, column_name, data_type, is_nullable, column_default, character_maximum_length } = col;
      
      if (!schema.tables[table_name]) {
        schema.tables[table_name] = { columns: [] };
      }

      schema.tables[table_name].columns.push({
        name: column_name,
        type: data_type,
        nullable: is_nullable,
        default: column_default,
        maxLength: character_maximum_length,
        isPrimaryKey: primaryKeys.has(`${table_name}.${column_name}`)
      });
    }

    return schema;
  } finally {
    await client.end().catch(() => {});
  }
}

/**
 * Connects to MySQL and retrieves the schema.
 */
async function fetchMysqlSchema(config) {
  const connection = await mysql.createConnection({
    host: config.host,
    port: parseInt(config.port, 10) || 3306,
    user: config.user,
    password: config.password,
    database: config.database
  });

  try {
    const columnsQuery = `
      SELECT 
        table_name, 
        column_name, 
        data_type, 
        is_nullable, 
        column_default,
        character_maximum_length,
        column_key
      FROM 
        information_schema.columns 
      WHERE 
        table_schema = ?
      ORDER BY 
        table_name, ordinal_position;
    `;
    
    const [rows] = await connection.execute(columnsQuery, [config.database]);

    const schema = { tables: {} };
    for (const col of rows) {
      const { 
        TABLE_NAME, 
        COLUMN_NAME, 
        DATA_TYPE, 
        IS_NULLABLE, 
        COLUMN_DEFAULT, 
        CHARACTER_MAXIMUM_LENGTH, 
        COLUMN_KEY 
      } = col;

      const tableName = TABLE_NAME;
      const columnName = COLUMN_NAME;

      if (!schema.tables[tableName]) {
        schema.tables[tableName] = { columns: [] };
      }

      schema.tables[tableName].columns.push({
        name: columnName,
        type: DATA_TYPE,
        nullable: IS_NULLABLE,
        default: COLUMN_DEFAULT,
        maxLength: CHARACTER_MAXIMUM_LENGTH,
        isPrimaryKey: COLUMN_KEY === 'PRI'
      });
    }

    return schema;
  } finally {
    await connection.end().catch(() => {});
  }
}
