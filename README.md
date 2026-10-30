# MongoDB

![Build Status](https://github.com/janis-commerce/mongodb/workflows/Build%20Status/badge.svg)
[![Coverage Status](https://coveralls.io/repos/github/janis-commerce/mongodb/badge.svg?branch=master)](https://coveralls.io/github/janis-commerce/mongodb?branch=master)
[![npm version](https://badge.fury.io/js/%40janiscommerce%2Fmongodb.svg)](https://www.npmjs.com/package/@janiscommerce/mongodb)

## Installation

```sh
npm install --save @janiscommerce/mongodb
```

## :new: Changes from _v3.0.0_

### MongoDB Driver v7

Now we are using [mongodb](https://www.npmjs.com/package/mongodb) `^7.x.x` version of the driver (upgraded from v4)

## Migration guide 3.x → 4.0

`4.0.0` upgrades the underlying [mongodb](https://www.npmjs.com/package/mongodb) driver from `^4.x.x` to `^7.6.0`, which brings breaking changes (additive and non-breaking changes are marked):

- **Node version**: the driver requires Node `>= 20.19.0`.
- **`ObjectId` requires `new`**: calling it without `new` now throws.
- **`increment()` returns the post-update document** instead of the pre-update one.
- **`dropCollection()` no longer throws for a non-existent collection**.
- **Connection strings use strict booleans**: `ssl=1`/`retryWrites=yes` are rejected.
- **`multiUpdate()` with `rawResponse` resolves instead of rejecting** on write errors.
- **`aggregate()` no longer defaults `getMore` batches to `1000`**.
- **`distinct()` maps `id` to `_id`**: filtering by `id` now matches (before it matched nothing).
- **`aggregate()` converts the ids inside `$in`, `$nin`, `$eq` and `$ne` in `$match`**, and maps `_id` to `id` only when it is an `ObjectId` or a string (a number or an object `_id` is kept as `_id`).
- **`createIndexes([])` rejects with code `10` (`INVALID_INDEX`)** instead of code `4`.
- **Invalid ids reject with `MongoDBError` code `12` (`INVALID_ID`)**: before, most methods threw a raw `BSONError` and `insert()`/`update()` wrapped it with code `4`.
- **A `MongoDBError` thrown inside a method is no longer re-wrapped with code `4`**: `update()` now rejects with its own code (`8`, `11`, `13`) and connection errors are wrapped once.
- **Non object `filters` reject with code `13` (`INVALID_FILTERS`)**: before, the `MongoDBError` had no `code` (code `4` in `update()`).
- **`increment()` adds `id`** (string) to the returned document, keeping `_id` (additive).
- **`dropIndexes()` is deterministic**: it waits for every drop before rejecting (not breaking).

See [`docs/migration-v3-to-v4.md`](docs/migration-v3-to-v4.md) for the full detail, code examples and a migration checklist.

## Models
Whenever the `Model` type is mentioned in this document, it refers to an instance of [@janiscommerce/model](https://www.npmjs.com/package/@janiscommerce/model).

This is used to configure which collection should be used, which unique indexes it has, among other stuff.

## API

### `new MongoDB(config)`

<details>

<summary>Constructs the MongoDB driver instance, connected with the `config` object.</summary>

**Properties:**

- connectionString `String` (optional): Full connectionString to connect, default none. When it is not received, the connection string is built from `protocol`, `host`, `port`, `user` and `password`. _Since 3.9.0_
- host `String` (optional): MongoDB host, default: `localhost`
- protocol `String` (optional): host protocol, default: `mongodb://`
- port `Number` (optional): host port, default none
- user `String` (optional): host username, default none
- password `String` (optional): host user password, default none
- database `String` (optional): MongoDB database, default none. When it is received, it takes precedence over the database of the connection string. When it is not received, the database of the connection string is used
- limit `Number` (optional): Default limit for `get`/`getTotals` operations, default: `500`

**Usage:**
```js
const MongoDB = require('@janiscommerce/mongodb');

const Model = require('./myModel');

const mongo = new MongoDB({
   protocol: 'mongodb://',
   host: 'localhost',
   port: 27017
   user: 'some-user',
   password: 'super-secure-password',
   database: 'great-database'
});

const model = new Model();

// await mongo.[methodName](model);
```

</details>

### ***async*** `insert(model, item)`

<details>
<summary>Inserts one document in a collection</summary>

- model: `Model`: A model instance
- item: `Object`: The item to save in the collection

- Resolves `String`: The *ID* of the inserted item or rejects on failure.

**Usage:**
```js
await mongo.insert(model, {
   id: 1,
   name: 'test'
});
// > '000000054361564751d8516f'
```

</details>

### ***async*** `multiInsert(model, items, options)`

<details>
<summary>Inserts multiple documents in a collection</summary>

This methods uses the `insertMany()` command.

**Since 3.0.0**. Inserts using MongoDB `ordered: false` to ensure inserting valid items no matter the order of the items received.

- model: `Model`: A model instance
- item: `Array<Object>`: The items to save in the collection
- options: `Object`:
	- failOnDuplicateErrors: `Boolean`: **Since 3.0.0**. When **true** `multiInsert()` will reject on 'duplicate key' errors. Default: **false**.

- Resolves `Array<Object>`: Items inserted, adding the `id` of every item inserted item
- Rejects `Error` When something bad occurs

**Example:**

```js
const itemsInserted = await mongo.multiInsert(model, [
   { id: 1, name: 'Red' },
   { id: 2, name: 'Blue' },
   { id: 3, name: 'Green' }
]);
/**
 * itemsInserted: [
 * 	{ id: 1, name: 'Red' },
 * 	{ id: 2, name: 'Blue' },
 * 	{ id: 3, name: 'Green' }
 * ]
*/
```

**Example when duplicate keys:**

```js
const itemsInserted = await mongo.multiInsert(model, [
   { refId: 1, name: 'Red' },
   { refId: 2, name: 'Blue' },
   { refId: 2, name: 'Blue' }, // repeated, assuming refId is associated to an unique index
   { refId: 3, name: 'Green' }
]);
/**
 * itemsInserted: [
 * 	{ id: '640887ca7371be16d9bda607', refId: 1, name: 'Red' },
 * 	{ id: '640887ceb9f381f8ae167f67', refId: 2, name: 'Blue' },
 * 	{ id: '640887d5927c84d0cd6d6d72', refId: 3, name: 'Green' }
 * ]
*/
```

> :warning: When no items were inserted will return an empty array []

</details>

### ***async*** `update(model, values, filter, options)`

<details>
<summary>Updates one or more documents in a collection</summary>

- model: `Model`: A model instance
- values: `Object` or `Array<Object>`: The values to set in the documents
- filter: `Object`: Filter criteria to match documents
- options: `Object`: Optional parameters (such as [arrayFilters](https://docs.mongodb.com/v3.6/release-notes/3.6/#arrayfilters)) of the query [See more](https://docs.mongodb.com/v3.6/reference/method/db.collection.updateMany/#definition)
	- `updateOne`: _Boolean_. When receive as **true**, `updateOne()` operation will be used, otherwise `updateMany()` is used.
	- `skipAutomaticSetModifiedData`: _Boolean_. When receive as **true**, the field `dateModified` is not updated automatically.

- Resolves `Number`: The number of modified documents (`modifiedCount`). Documents matched but not modified are not counted, and neither are documents created with `upsert: true` (it resolves `0` when the document was created)
- Rejects `Error` When something bad occurs

**Usage:**
```js
// Updating an item
await mongo.update(
   model,
   { name: 'foobar', color: 'red' }, // the values to update
   { id: 1 } // the filter
);
// > 1

// Updating the enire collection...
await mongo.update(
   model,
   { status: 'active' }, // the values to update
);
// > Number

// Updating certain elements of an array
/* Sample document to match
{
	_id: ObjectID('5df0151dbc1d570011949d86'),
	items: [{ name: 'foo', price: 90 },{ name: 'bar', price: 45 }]
}
*/
await mongo.update(
   model,
   { $set: { "items.$[elem].price" : 100 } }, // the values to update
   {}
   { arrayFilters: [ { "elem.price": { $gte: 85 } } ] }
)
// > Number
/* Output
{
	_id: ObjectID('5df0151dbc1d570011949d86'),
	items: [{ name: 'foo', price: 100 },{ name: 'bar', price: 45 }]
}
*/
```

</details>

### ***async*** `distinct(model, [parameters])`

<details>
<summary>Searches distinct values of a property in a collection</summary>

- model: `Model`: A model instance
- parameters: `Object` (optional): The query parameters. Default: `{}`. It accepts `key` (the field name to get distinct values from), `filters` (described below in `get()` method) and `readPreference` (described below in `get()` method)

- Resolves `Array<*>`: An array with the distinct values of `key` (values, not documents)
- Rejects `Error` When something bad occurs

> Like `get()`, a filter by `id` (and the fields with `isID: true`) is mapped to `_id` as `ObjectId`. A raw `_id` filter using `{ raw: true, value }` still works.

**Usage:**
```js
await mongo.distinct(model, { key: 'color', filters: { status: 'active' } });
// > ['Red', 'Blue']

```

</details>

### ***async*** `get(model, [parameters])`

<details>
<summary>Searches documents in a collection</summary>

- model: `Model`: A model instance
- parameters: `Object` (optional): The query parameters. Default: `{}`

- Resolves `Array<Object>|Cursor`: An array of documents (default) or MongoDB cursor when `returnType: 'cursor'` is specified
- Rejects `Error` When something bad occurs

**Available parameters: (all of them are optional)**

- order `Object`: Sets the sorting criteria of the matched documents, for example: `{ myField: 'asc', myOtherField: 'desc' }`
- limit `Number`: Sets the page size when fetching documents. Defaults to the limit of the constructor.
- page `Number`: Sets the current page to retrieve.
- filters `Object|Array<Object>`: Sets the criteria to match documents. An object means AND operation between multiple filters. An array mean an OR operation. See examples [below](#filters).
- fields `Array<String>`: **Since 2.7.0**. Specific fields to be returned in the query for every document. This feature uses MongoDB projections. See more: https://www.mongodb.com/docs/manual/tutorial/project-fields-from-query-results/
- excludeFields `Array<String>`: **Since 2.7.0**. Specific fields to exclude in the query for every document. Available when `fields` was not received. This feature also uses MongoDB projections.
- returnType `String`: When set to `'cursor'`, returns the MongoDB cursor directly instead of converting it to an array. This allows for advanced cursor operations and streaming of large datasets.
- hint `String|Object`: Sets the hint for the query. **Since 3.15.0**.
- readPreference `String`: Sets the read preference for the query. Valid values: `'primary'`, `'primaryPreferred'`, `'secondary'`, `'secondaryPreferred'`, `'nearest'`. **Since 3.17.0**.

Parameters example:
```js
{
   limit: 1000, // Default 500 from config
   page: 2,
   order: {
      itemField: 'asc'
   },
   filters: {
      itemField: 'foobar',
      otherItemField: {
         'value': ['foo', 'bar'],
         'type' : 'in'
      }
   },
	fields: ['itemField', 'otherItemField'],
	returnType: 'cursor' // Returns MongoDB cursor directly
}
```

#### Filters

The filters have a simpler structure than raw mongo filters, in order to simplify it's usage.

**Filter types**

The filter types can be defined in the model static getter `fields` like this:
```js
class MyModel extends Model {
	static get fields() {
		return {
			myField: {
				type: 'greaterOrEqual'
			}
		}
	}
}
```

It can also be overriden in each query like this:
```js
mongodb.get(myModel, {
	filters: {
		myField: {
			type: 'lesserOrEqual',
			value: 10
		}
	}
});
```

The mapper option for a field is only read from the model static getter `fields` (a `mapper` sent inside a query filter is ignored). It can take three forms:
```js
class MyModel extends Model {
	static get fields() {
		return {
			myField: {
				type: 'lesserOrEqual',
				mapper: 'toDate'
			}
		}
	}
}

mongodb.get(myModel, {
	filters: {
		myField: '2024-01-01'
	}
});
```

- Function: The value will pass through this function as a custom mapper.
- String: It will attempt to access existing mappers within the package.
- `false`: This disables any default mapper the field may have.

For specific fields like dateCreated, dateCreatedFrom, dateCreatedTo, dateModified, dateModifiedFrom, and dateModifiedTo, it's important to note that they pass through the default mapper toDate by default.

In all cases, if the mapper does not conform to these specifications, an error will be raised.

The following table shows all the supported filter types, and it's equivalence:

| Type           | Mongo equivalence |
| -------------- | ----------------- |
| equal          | $eq               |
| notEqual       | $ne               |
| greater        | $gt               |
| greaterOrEqual | $gte              |
| lesser         | $lt               |
| lesserOrEqual  | $lte              |
| in             | $in               |
| notIn          | $nin              |
| search              | $regex            |
| caseSensitiveSearch | $regex            |
| all            | $all              |
| exists         | $exists           |
| text           | $text             |
| elemMatch      | $elemMatch        |
| nearSphere     | $nearSphere       |
| geoIntersects  | $geoIntersects    |

If the type isn't defined in the model nor in the query, it defaults to `equal` for single valued filters or `in` for multivalued filter.

You can also pass an _unsupported_ mongodb `type` (it must start with the `$` character, for example: `$mod`).

**Search filters**

The `search` filter type generates a `$regex` query. The case insensitive flag (`i`) is automatically set based on the filter value: if the value contains any letter characters (including accented letters like `é`, `ñ`, `Ö`, etc.), the `i` flag is added. If the value contains only non-letter characters (digits, symbols, etc.), the `i` flag is omitted, allowing MongoDB to use indexes for better performance.

The `caseSensitiveSearch` filter type also generates a `$regex` query but never adds the `i` flag, regardless of the filter value. Use this when you need an exact case-sensitive regex match or if you know the value will not contain any letter characters.

**Internal field names**

The name of a filter and the field that it will match can differ. To achieve that, you must declare it in the model static getter `fields`:

```js
class MyModel extends Model {
	static get fields() {
		return {
			externalFieldName: {
				field: 'internalFieldName'
			}
		}
	}
}
```

**Mongo ObjectIds**

The fields of type `ObjectId` can be defined in the model this way:
```js
class MyModel extends Model {
	static get fields() {
		return {
			someIdField: {
				isID: true
			}
		}
	}
}
```

The package will handle the `string` to `ObjectId` conversion automatically for you. The `id` field is also automatically mapped to `_id` and converted to an `ObjectId`

It also maps `_id` field to `id` when retrieving documents.

The `ObjectId` constructor is also re-exported from the package's entrypoint, in case you need to build one manually (same reference as `require('mongodb').ObjectId`):
```js
const { ObjectId } = require('@janiscommerce/mongodb');

const id = new ObjectId('5df0151dbc1d570011949d86');
```

**Example**

Putting it all together, here's a complete example with all possible configurations:

```js

class MyModel extends Model {
	static get fields() {
		return {
			otherIdField: {
				isID: true
			},
			greaterField: {
				type: 'greaterOrEqual'
			},
			overridenField: {
				type: 'search'
			},
			externalFieldName: {
				field: 'internalFieldName'
			}
		}
	}
}

mongodb.get(myModel, {
	filters: {
		id: '5df0151dbc1d570011949d86',
		otherIdField: ['5df0151dbc1d570011949d87', '5df0151dbc1d570011949d88'],
		greaterField: 15,
		overridenField: {
			type: 'exists',
			value: true
		},
		externalFieldName: true,
		someOtherField: ['foo', 'bar']
	}
});

// This is converted to the following mongo filter:
{
	_id: {
		$eq: ObjectId('5df0151dbc1d570011949d86') // `id` is mapped to `_id` and converted to ObjectId, default $eq type
	},
	otherIdField: {
		$in: [ObjectId('5df0151dbc1d570011949d87'), ObjectId('5df0151dbc1d570011949d88')] // Converted to ObjectId by model, default $in type
	},
	greaterField: {
		$gte: 15 // $gte type defined by model
	},
	overridenField: {
		$exists: true // $exists type overriden by query
	},
	internalFieldName: {
		$eq: true // Field name defined by model, default $eq type
	},
	someOtherField: {
		$in: ['foo', 'bar'] // Default $in type
	}
}
```

#### Nested filters
If you want to filter by fields inside objects, you can use nested filters. For example:
```js
{

/* Sample document to match
{
	_id: ObjectID('5df0151dbc1d570011949d86'),
	someField: {
		foo: 'bar'
	}
}
*/
mongodb.get(myModel, {
	filters: {
		'someField.foo': 'bar'
	}
});
```

**Usage:**
```js
await mongo.get(model, {})
// > [ ... ] // Every document in the collection, up to 500 documents.

// finding documents with a specific filter
await mongo.get(model, { filters: { id: 1 } })
// > [{ id: 1, name: 'foobar' }]

// finding the page 2 of elements with value "foo" with a page size of 10 elements.
await mongo.get(model, { limit: 10, page: 2 filters: { name: 'foo' } })
// > [ ... ] // The second page of 10 documents matching name equals to 'foo'.

// finding all entries ordered descendently by id
await mongo.get(model, { order: { id: 'desc' } });
// > [ ... ] // Every document in the collection, ordered by descending id, up to 500 documents.

// returning MongoDB cursor directly for advanced operations
const cursor = await mongo.get(model, { returnType: 'cursor' });
// > MongoDB Cursor object // Allows for streaming, custom iteration, etc.
```

</details>

### ***async*** `getPaged(model, parameters, callback)`

<details>
<summary>Searches all documents from a collection that matches with filters</summary>

> This method uses _cursors_ with [Asynchronous Iteration](https://www.mongodb.com/docs/drivers/node/current/fundamentals/crud/read-operations/cursor/#asynchronous-iteration).

Find and accumulates documents in batch using `parameters.limit` or default value (500), for each batch calls the callback received.
Returns the `total` documents quantity, the `batchSize` used and the number `pages` found.

#### Parameters
- model: `Model`: A model instance
- parameters: `Object`: The query parameters. Use `{}` when no special parameter needed. This parameters are the same defined in `get()` method
- callback: `function`:  A function to be executed for each page. Receives three arguments: the items found for the page, the current page number and the batch size used.

#### Response
- response: `Object`
	- total: `Integer`: The documents total quantity.
	- batchSize: `Integer`: The batch size used in `find()` query operations.
	- pages: `Integer`: The totals pages found.

#### Example
```js
const { total, batchSize, pages } = await myModel.getPaged(model, { filters: { status: 'active' } }, (items, page, limit) => {
	// do some stuff with the "page" items
});

```

</details>

### ***async*** `getTotals(model, filter, params)`

<details>
<summary>Gets information about the quantity of documents matched by filters if present or the last call to the `get()` method.</summary>

- model: `Model`: A model instance used for the query. **IMPORTANT**: This must be the same instance.
- filter `Object|Array<Object>`: Sets the criteria to match documents. An object means AND operation between multiple filters. An array mean an OR operation. See examples [above](#filters).
- params `Object`: Sets the parameters to match documents.

- Resolves `Object`: An object containing the totalizers
- Rejects `Error` When something bad occurs

**Available parameters: (all of them are optional)**
- limit `Number`: Sets the max amount of matching documents to count. Defaults to count all matching documents. This will be ignored if no filter is provided, using `db.collection.estimatedDocumentCount()` light operation.
- hint `String|Object`: Sets the hint for the query. **Since 3.15.0**.
- readPreference `String`: Sets the read preference for the query. Valid values: `'primary'`, `'primaryPreferred'`, `'secondary'`, `'secondaryPreferred'`, `'nearest'`. **Since 3.17.0**.

Return example:
```js
{
   total: 140,
   pageSize: 60,
   pages: 3,
   page: 1
}
```

If the last query response was empty, it will just return the `total` and `pages` properties with a value of zero.

When no `get()` was executed before with the same model instance, `page` is `0`.



**Since *3.2.0*:**
- Added filter to params. If no filter param is present it will use last query filters. If no query was executed before, it will return the totals of the whole collection without filters.

**Since *2.5.8*:**
- If no query was executed before, it will return the totals of the whole collection without filters.

**Since *3.13.0*:**
- `params.limit` can now be used to cap the total amount of documents to count.

**Usage:**
```js
// getTotals
result = await mongo.getTotals(model);
// > { page: 0, pageSize: 500, pages: 1, total: 4 } // page is 0 when there was no previous get()

// with filter
result = await mongo.getTotals(model, { name: 'foo' });
// > { page: 0, pageSize: 500, pages: 1, total: 1 }

// with limit
result = await mongo.getTotals(model, {}, { limit: 100 });
// > { page: 0, pageSize: 500, pages: 1, total: 5456 } -> 5456 is the total of documents in the collection, ignoring the limit because estimatedDocumentCount is used.

// with limit and filter
result = await mongo.getTotals(model, { status: 'active' }, { limit: 6000 });
// > { page: 0, pageSize: 500, pages: 12, total: 6000 } -> the count stops at 6000 even if the filter matches more documents.
```

</details>

### ***async*** `save(model, item, setOnInsert, options)`

<details>
<summary>Inserts or updates a document in a collection.</summary>

- model: `Model`: A model instance used for the query.
- item: `Object`: The item to upsert in the collection
- setOnInsert: `Object`: Default values to insert on Items.
- options: `Object` (optional): Additional options for the save operation. **Since 3.18.0**.
  - `skipAutomaticSetModifiedData`: `Boolean`. When **true**, the field `dateModified` is not updated automatically (no `$currentDate` on `dateModified`). Default: **false**.

- Resolves `String`: The document id
- Rejects `Error` When something bad occurs

This operation uses unique indexes in order to update existing documents. If `id` is provided in the item, it will be used. Otherwise, it will try to match a unique index defined in the model. If no unique index can be matched by the item, it will reject an error.

**Usage:**
```js
// save insert
await mongo.save(model, {
   unique: 1,
   name: 'test'
});
// > '000000054361564751d8516f'

// save update
await mongo.save(model, {
   id: '00000058faf66849077316ba',
   unique: 1,
   name: 'test'
});
// > '00000058faf66849077316ba'

// save update
await mongo.save(model, {
   unique: 2,
   name: 'test-2'
}, { status: 'active' });
// > '00000058faf66849077316bb'
/* In DB:
{
   _id: '00000058faf66849077316bb',
   unique: 2,
   name: 'test-2',
   dateCreated: ISODate("2020-01-14T14:01:29.170Z"),
   status: 'active'
}
*/

// save update
await mongo.save(model, {
   unique: 2,
   name: 'test-2',
   status: 'inactive'
}, { status: 'active' });
// > '00000058faf66849077316bb'
/* In DB:
{
   _id: '00000058faf66849077316bb',
   unique: 2,
   name: 'test-2',
   dateCreated: ISODate("2020-01-14T14:01:29.170Z"),
   status: 'inactive'
}
*/

// save without touching dateModified (same behavior as update `skipAutomaticSetModifiedData`)
await mongo.save(model, { id: '...', name: 'x' }, {}, { skipAutomaticSetModifiedData: true });
```
</details>

### ***async*** `multiSave(model, items, setOnInsert, options)`

<details>
<summary>Inserts or updates multiple documents in a collection (bulk upsert).</summary>

- model: `Model`: A model instance used for the query.
- items: `Array<Object>`: The items to upsert in the collection
- setOnInsert: `Object`: Default values to insert on Items.
- options: `Object` (optional): Additional options for the multiSave operation. **Since 3.18.0**.
  - `skipAutomaticSetModifiedData`: `Boolean`. When **true**, the field `dateModified` is not updated automatically on any item. Default: **false**.

- Resolves `Boolean`: `true` if items can be upserted
- Rejects `Error` When something bad occurs

**Usage:**
```js
await mongo.multiSave(model, [
   { id: 1, name: 'test 1' },
   { id: 2, name: 'test 2' },
   { id: 3, name: 'test 3' }
]);
// > true
```

</details>

### ***async*** `multiUpdate(model, operations, options)`

<details>
<summary>Updates multiple documents in a collection.</summary>

- model: `Model`: A model instance used for the query.
- operations: `Array<Object>`: Array of objects, each one defines a filter and the data to update in the documents that match. Each object represents an individual update operation in the database.
- operations.filter: `Object`: Filters used to select the documents to update.
- operations.data: `Object`: Fields and values to update in the documents that match the corresponding filter.
- operations.options: `Object` (optional): Options for each individual operation:
  - `updateOne: boolean` If `true`, uses `updateOne()` operation (updates only the first matching document). If `false` or not provided, uses `updateMany()` operation (updates all matching documents).
  - `skipAutomaticSetModifiedData: boolean` If `true`, the `dateModified` field is not automatically updated.
- options: `Object` (optional): Global options for the entire multiUpdate operation:
  - `rawResponse: boolean` If `true`, resolves an object with detailed information about the bulkWrite operation result (number of modified documents, write errors, per-operation outcome). By default, resolves `true` for backward compatibility.

- Resolves `Boolean`: `true` if the operation was successful, when `rawResponse` is not used.
- Resolves `Object`: The detailed result, when `rawResponse: true` is used. It also resolves when the server reports write errors, with `success: false` and the failures detailed in `writeErrors` and `operations[]`.
- Rejects `MongoDBError` When something bad occurs. With `rawResponse: true`, write errors no longer reject: only failures that abort the whole bulk write do (connection, timeout, invalid operation).

**Ordering:** with `rawResponse: true` the bulk write is executed as **unordered**, so every operation is attempted even if a previous one fails. Without `rawResponse` it is executed as **ordered**, so it stops at the first failing operation. _Since 4.0.0_

**Basic usage (updateMany by default):**
```js
await mongo.multiUpdate(model, [
   { filter: { id: [1,2,3] }, data: { name: 'test 1' } },
   { filter: { otherId: 4 }, data: { name: 'test 2' } }
]);
// > true
```

**Usage with updateOne operations:**
```js
await mongo.multiUpdate(model, [
   {
     filter: { status: 'pending' },
     data: { status: 'processing' },
     options: { updateOne: true } // Only updates the first document found
   },
   {
     filter: { category: 'electronics' },
     data: { price: 100 },
     options: { updateOne: false } // Updates all matching documents (same as default)
   }
]);
// > true
```

**Advanced usage with rawResponse:**
```js
const result = await mongo.multiUpdate(model, [
   { filter: { id: [1,2,3] }, data: { name: 'test 1' } },
   { filter: { otherId: 4 }, data: { name: 'test 2' } }
], { rawResponse: true });

/* result:
{
  success: true,
  modifiedCount: 2, // number of documents modified
  matchedCount: 2,  // number of documents matched by the filters
  upsertedCount: 0,
  insertedCount: 0,
  deletedCount: 0,
  writeErrors: [],       // array of WriteError, one per failed operation
  writeConcernErrors: [], // array of WriteConcernError, empty if none occurred
  operations: [     // detailed information for each operation
    {
      index: 0,
      filter: { id: [1,2,3] },
      data: { name: 'test 1' },
      options: undefined,
      success: true,
      errors: []
    },
    {
      index: 1,
      filter: { otherId: 4 },
      data: { name: 'test 2' },
      options: undefined,
      success: true,
      errors: []
    }
  ]
}
*/

// You can easily identify which operations succeeded and which failed:
const successfulOperations = result.operations.filter(operation => operation.success);
const failedOperations = result.operations.filter(operation => !operation.success);

console.log(`Successful operations: ${successfulOperations.length}`);
console.log(`Failed operations: ${failedOperations.length}`);
```

**Usage with rawResponse when the server reports write errors:**
```js
const result = await mongo.multiUpdate(model, [
   { filter: { name: 'test 1' }, data: { extra: 1 } },
   { filter: { name: 'test 2' }, data: { name: 'test 1' } }, // violates a unique index on `name`
   { filter: { name: 'test 3' }, data: { extra: 3 } }
], { rawResponse: true });

/* result:
{
  success: false,         // at least one operation failed
  modifiedCount: 2,       // the operations after the failing one are applied too: the bulk write is unordered
  matchedCount: 2,
  upsertedCount: 0,
  insertedCount: 0,
  deletedCount: 0,
  writeErrors: [          // one WriteError per failed operation, `index` is the position in `operations`
    { index: 1, code: 11000, errmsg: 'E11000 duplicate key error collection...' }
  ],
  writeConcernErrors: [],
  operations: [
    { index: 0, filter: { name: 'test 1' }, data: { extra: 1 }, options: undefined, success: true, errors: [] },
    {
      index: 1,
      filter: { name: 'test 2' },
      data: { name: 'test 1' },
      options: undefined,
      success: false,
      errors: [{ index: 1, code: 11000, errmsg: 'E11000 duplicate key error collection...' }]
    },
    { index: 2, filter: { name: 'test 3' }, data: { extra: 3 }, options: undefined, success: true, errors: [] }
  ]
}
*/
```

</details>

### ***async*** `remove(model, item)`

<details>
<summary>Removes a document from a collection.</summary>

- model: `Model`: A model instance used for the query.
- item: `Object`: The items to be removed

- Resolves `Boolean`: `true` if one document was removed. `false` otherwise.
- Rejects `Error` When something bad occurs

This operation uses unique indexes in order to remove an existing document. If `id` is provided in the item, it will be used. Otherwise, it will try to match a unique index defined in the model. If no unique index can be matched by the item, it will reject an error.

**Usage:**
```js
await mongo.remove(model, { id: '0000000055f2255a1a8e0c54' });
// > true|false
```

</details>

### ***async*** `multiRemove(model, filter)`

<details>
<summary>Removes one or more documents in a collection.</summary>

- model: `Model`: A model instance
- filter: `Object`: Filter criteria to match documents

- Resolves `Number`: Number that represents the amount of removed documents.
- Rejects `Error` When something bad occurs

> :warning: An empty filter (`undefined`, `{}` or `[]`) is not rejected and **removes every document of the collection**. Make sure the filter is never empty.

**Usage:**
```js
await mongo.multiRemove(model, { name: { type: 'search', value: 'test' } });
// > 5
```

</details>

### ***async*** `increment(model, filters, incrementData, setData)`

<details>
<summary>Increment or decrement values in a registry.</summary>

- model: `Model`: A model instance used for the query.
- filters: `Object`: Unique Filter criteria to match documents
- incrementData: `Object`: The fields with the values to increment or decrement to updated in the collection (values must be *number* type).
- setData: `Object`: extra data to be updated in the registry

- Resolves `Object|null`: The updated document (after applying the increment), or `null` if no document matched the filters. The document has the `id` as a string added, and the `_id` as `ObjectId` is kept
- Rejects `Error` When something bad occurs

**Usage:**
```js
await mongo.increment(model, { status: 'pending' }, { pendingDaysQuantity: 1 }, { updatedDate: new Date() });
/* Output:
{
   id: '5df0151dbc1d570011949d86',
   _id: ObjectID('5df0151dbc1d570011949d86'),
   status: 'pending',
   pendingDaysQuantity: 4,
   updatedDate: ISODate("2020-11-09T14:01:29.170Z"),
   dateModified: ISODate("2020-11-09T14:01:29.170Z") // always set by the package
}
*/
```

</details>

### ***async*** `dropCollection(collection)`

<details>
<summary>Drops a collection from the database of the current `config`.</summary>

- collection: `String`: The name of the collection to drop.

- Resolves `Boolean`: `true` if the collection was dropped. If the collection did not exist, it no longer rejects: resolves `false` on MongoDB 6.0, or `true` on MongoDB 7.0+ (the `drop` command is idempotent on those versions). To know beforehand whether the collection existed, check it separately (e.g. with `getIndexes()` or by listing collections).
- Rejects `Error` When something bad occurs (other than a non-existent collection)

**Usage:**
```js
await mongo.dropCollection('myCollection');
// > true|false
```

</details>

### ***async*** `getIndexes(model)`

<details>
<summary>Get the indexes from the collection.</summary>

- model `Model`: A model instance

- Resolves `Array<object>`: An array with the raw indexes returned by the MongoDB driver (`v`, `key`, `name` and the options of each index, such as `unique`). It includes the default `_id_` index
- Rejects `Error`: When something bad occurs (for example, when the collection does not exist)

**Usage:**
```js
await mongo.getIndexes(model);
/* > [
	{ v: 2, key: { _id: 1 }, name: '_id_' },
	{ v: 2, key: { field: 1 }, name: 'some-index', unique: true }
]
*/
```

</details>

### ***async*** `createIndex(model, index)`

<details>
<summary>Creates an index into the collection.</summary>

- model `Model`: A model instance
- index `Object`: An object with the following properties:
   - name `String` (Required): The index name
   - key `Object` (Required): The index key with the fields to index
   - unique `Boolean` (Optional): Indicates if the index must be unique or not
   - expireAfterSeconds `Number` (Optional): Seconds to keep the documents (TTL index)
   - partialFilterExpression `Object` (Optional): Filter to index only the documents that match it
   - sparse `Boolean` (Optional): Indicates if the index must be sparse or not

- Resolves `Boolean`: `true` if the index was successfully created
- Rejects `Error`: When something bad occurs

**Usage:**
```js
await mongo.createIndex(model, {
   name: 'some-index',
   key: { field: 1 },
   unique: true
});
// > true
```

</details>

### ***async*** `createIndexes(model, indexes)`

<details>
<summary>Creates multiple indexes into the collection.</summary>

- model `Model`: A model instance
- indexes `Array<Object>`: The indexes to create. Each one accepts the same properties as `createIndex()`:
   - name `String` (Required): The index name
   - key `Object` (Required): The index key with the fields to index
   - unique `Boolean` (Optional)
   - expireAfterSeconds `Number` (Optional)
   - partialFilterExpression `Object` (Optional)
   - sparse `Boolean` (Optional)

- Resolves `Boolean`: `true` if the indexes were successfully created
- Rejects `Error`: When something bad occurs. An empty array `[]` rejects with code `10` (`INVALID_INDEX`) without calling the server. Creating an existing index again with the same name, key and options is idempotent

**Usage:**
```js
await mongo.createIndexes(model, [
   { name: 'some-index', key: { field: 1 }, unique: true },
   { name: 'ttl-index', key: { expiresAt: 1 }, expireAfterSeconds: 3600 },
   { name: 'partial-index', key: { code: 1 }, partialFilterExpression: { code: { $exists: true } } },
   { name: 'sparse-index', key: { optional: 1 }, sparse: true }
]);
// > true
```

</details>

### ***async*** `dropIndex(model, indexName)`

<details>
<summary>Drops an index from the collection.</summary>

- model `Model`: A model instance
- indexName `String`: The name of the index to drop

- Resolves `Boolean`: `true` if the index was dropped
- Rejects `Error`: When the index name is not a string, or when something bad occurs (for example, the index does not exist, or it is the `_id_` index)

**Usage:**
```js
await mongo.dropIndex(model, 'some-index');
// > true
```

</details>

### ***async*** `dropIndexes(model, indexNames)`

<details>
<summary>Drops multiple indexes from the collection.</summary>

- model `Model`: A model instance
- indexNames `Array<String>`: The names of the indexes to drop

- Resolves `Boolean`: `true` if every index was dropped. An empty array drops nothing and resolves `true`
- Rejects `Error`: When `indexNames` is not an array, or when something bad occurs

> The indexes are dropped in parallel and the call waits for all of them. If one fails (for example, it does not exist), the call rejects with the first error (in `indexNames` order) once every drop has finished, and the other indexes are already dropped.

**Usage:**
```js
await mongo.dropIndexes(model, ['some-index', 'other-index']);
// > true
```

</details>

### ***async*** `dropDatabase()`

<details>
<summary>Drops the database of the current `config`.</summary>

- Resolves `Boolean`: `true` when the database was dropped. It also resolves `true` if the database did not exist
- Rejects `Error` When something bad occurs

**Usage:**
```js
await mongo.dropDatabase();
// > true
```

</details>

### ***async*** `deleteAllDocuments(collection, filter)`

<details>
<summary>Deletes the documents of a collection, keeping the collection and its indexes.</summary>

- collection: `String`: The name of the collection
- filter: `Object` (optional): A raw MongoDB filter. When it is not received, every document is deleted

- Resolves `Number`: The amount of deleted documents
- Rejects `Error` When something bad occurs

> :warning: The filter is used as is, without the model filters parsing: `id` is not mapped to `_id`, and strings are not converted to `ObjectId`. To match by id use `{ _id: new ObjectId('...') }`.

**Usage:**
```js
await mongo.deleteAllDocuments('myCollection', { status: 'inactive' });
// > 2

await mongo.deleteAllDocuments('myCollection');
// > 10
```

</details>

### ***async*** `aggregate(model, stages, options)`

<details>
<summary>Runs an aggregation pipeline on the collection.</summary>

- model: `Model`: A model instance
- stages: `Array<Object>`: The pipeline stages, in the order to be executed
- options: `Object` (optional): Options passed as is to the driver `aggregate()` (for example `batchSize`, `allowDiskUse`, `hint`)

- Resolves `Array<Object>`: The computed results. The `_id` of every result is mapped to `id` as a string only when it is an `ObjectId` or a string. Any other `_id` (for example `null`, a number, a date, a boolean or an object in a `$group`) is left as `_id`, with its original type
- Rejects `Error` When `stages` is not an array, or when something bad occurs

**IDs conversion:** in the stages (for example in `$match`), an `id` field is converted to `_id` as `ObjectId`, and the fields declared with `isID: true` in the model are converted to `ObjectId` too. Plain values and the ids inside `$in`, `$nin`, `$eq` and `$ne` are converted, like in `get()`.

> A `$group` by a number, date, boolean or compound (object) `_id` is kept as `_id`, without any conversion: read `_id`, not `id`.

**Usage:**
```js
await mongo.aggregate(model, [
   { $match: { id: '5df0151dbc1d570011949d86' } },
   { $project: { name: 1 } }
], { allowDiskUse: true });
// > [{ id: '5df0151dbc1d570011949d86', name: 'foobar' }]
```

</details>
