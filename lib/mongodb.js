'use strict';

/**
 * @typedef {import('mongodb').Document} MongoDocument
 */

/**
 * @callback GetPagedCallback
 * @param {Array<Entity} items The items that where found in the current page
 * @param {number} page The page number
 * @param {number} limit The page max size
 * @returns {void | Promise<void>}
 */

/**
 * @typedef {object} GetTotalsResult
 * @property {number} total
 * @property {number} pageSize
 * @property {number} pages
 * @property {number} page
 */

/**
 * @typedef {object} UpdateOperation
 * Describes the parameters for an update operation in database.
 * This includes both the selection criteria and the new data to apply.
 *
 * @property {object} filter - The filter conditions used to select the documents to update.
 * For example, { age: { $gt: 18 } } selects documents where the age field is greater than 18.
 *
 * @property {object} data - The new values for the selected documents properties.
 * Each key-value pair represents a property to update and the new value to set.
 * For example, { name: "John", age: 30 } sets the 'name' to "John" and 'age' to 30.
 */

/**
 * @typedef {object} MultiUpdateOperationResult
 * Describes how a single update operation ended in a multiUpdate() detailed response.
 *
 * @property {number} index - The position of the operation in the operations array received by multiUpdate().
 * @property {object} filter - The filter of the operation.
 * @property {object} data - The data of the operation.
 * @property {object} [options] - The options of the operation.
 * @property {boolean} success - False when the server reported a write error for this operation.
 * @property {Array<object>} errors - The write errors reported for this operation.
 */

/**
 * @typedef {object} MultiUpdateRawResponse
 * The detailed response of multiUpdate() when the rawResponse option is used.
 *
 * @property {boolean} success - False when the bulk write reported write errors or a write concern error.
 * @property {number} modifiedCount
 * @property {number} matchedCount
 * @property {number} upsertedCount
 * @property {number} insertedCount
 * @property {number} deletedCount
 * @property {Array<object>} writeErrors - The write errors reported by the server, indexed by operation.
 * @property {Array<object>} writeConcernErrors - The write concern error reported by the server, if any.
 * @property {MultiUpdateOperationResult[]} operations - The outcome of every received operation.
 */

const { struct } = require('@janiscommerce/superstruct');

const logger = require('lllog')();

const { inspect } = require('node:util');

const ConfigValidator = require('./config-validator');

const { MongoWrapper, MongoBulkWriteError, ObjectId } = require('./mongodb-wrapper');

const MongoDBFilters = require('./mongodb-filters');
const MongoDBError = require('./mongodb-error');

const ObjectIdHelper = require('./helpers/object-id');
const MongoDBSort = require('./helpers/sort');
const UniqueMatcher = require('./helpers/unique-matcher');
const validateIndexes = require('./helpers/validate-indexes');
const SetOnInsertParser = require('./helpers/set-on-insert-parser');
const MongoDBProject = require('./helpers/project');

const IncrementValidator = require('./helpers/increment-validator');
const prepareDateCreated = require('./helpers/prepare-date-created');
const { getCommentOption } = require('./helpers/operation-comment');

const RETURN_TYPE = {
	CURSOR: 'cursor'
};

/**
 * @class MongoDB
 * @classdesc MongoDB driver module
 */
module.exports = class MongoDB {

	constructor(config) {
		this.config = ConfigValidator.validate(config);
		this.mongo = new MongoWrapper(this.config);
	}

	/**
	 * Get distinct values of a field
	 *
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @param {object} params parameters (key and filters)
	 * @return {Promise<Array>} mongodb distinct result
	 */
	async distinct(model, params = {}) {

		if(!model)
			throw new MongoDBError('Invalid or empty model', MongoDBError.codes.INVALID_MODEL);

		const { key } = params;

		if(!key || typeof key !== 'string')
			throw new MongoDBError(`Distinct key must be a string. Received ${inspect(key)}`, MongoDBError.codes.INVALID_DISTINCT_KEY);

		const filters = MongoDBFilters.parseFilters(params.filters, model);

		try {

			/* istanbul ignore next */
			if(process.env.MONGODB_DEBUG)
				logger.info(`distinct() ${model.constructor.table} - filters ${JSON.stringify(filters)}`);

			const res = await this.mongo.makeQuery(model, collection => collection.distinct(key, filters, {
				...params.readPreference && { readPreference: params.readPreference },
				...getCommentOption()
			}));

			return res;

		} catch(err) {
			throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);
		}
	}

	/**
	 * Get data from mongodb database
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @param {object} params parameters (limit and filters)
	 * @returns {Promise<MongoDocument[]>} The list of documents found
	 */
	async get(model, params = {}) {

		if(!model)
			throw new MongoDBError('Invalid or empty model', MongoDBError.codes.INVALID_MODEL);

		const limit = params.limit || this.config.limit;
		const page = params.page || 1;
		const sort = MongoDBSort.parseSortingParams(params.order);

		const filters = MongoDBFilters.parseFilters(ObjectIdHelper.ensureObjectIdsForWrite(model, params.filters || {}), model);
		const project = MongoDBProject.parse(params);

		try {

			/* istanbul ignore next */
			if(process.env.MONGODB_DEBUG)
				logger.info(`get() ${model.constructor.table} - filters ${JSON.stringify(filters)} - sort ${JSON.stringify(sort)}`);

			const result = await this.mongo.makeQuery(model, cursor => {

				cursor = cursor
					.find(filters, {
						...params.hint && { hint: params.hint },
						...params.readPreference && { readPreference: params.readPreference },
						...getCommentOption()
					});

				if(sort)
					cursor.sort(sort); // before project(), could need a field to sort()

				if(project)
					cursor.project(project);

				if(params.returnType === RETURN_TYPE.CURSOR)
					return cursor;

				cursor
					.skip((limit * page) - limit)
					.limit(limit);

				return cursor.toArray();
			});

			if(params.returnType === RETURN_TYPE.CURSOR)
				return result;

			model.totalsParams = {
				length: result.length,
				limit,
				page,
				filters,
				order: sort,
				...params.hint && { hint: params.hint },
				...params.readPreference && { readPreference: params.readPreference }
			};

			return result.map(document => ObjectIdHelper.mapIdForClient(document));

		} catch(err) {
			throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);
		}
	}

	/**
	 * Get data from mongodb database
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @param {object} params parameters (limit and filters)
	 * @param {GetPagedCallback} callback Function to call for each batch of items
	 * @returns {Promise<MongoDocument[]>} The list of documents found
	 */
	async getPaged(model, params, callback) {

		if(!model)
			throw new MongoDBError('Invalid or empty model', MongoDBError.codes.INVALID_MODEL);

		const sort = MongoDBSort.parseSortingParams(params.order);
		const batchSize = params.limit || this.config.limit;

		const filters = MongoDBFilters.parseFilters(ObjectIdHelper.ensureObjectIdsForWrite(model, params.filters || {}), model);
		const project = MongoDBProject.parse(params);

		try {

			/* istanbul ignore next */
			if(process.env.MONGODB_DEBUG)
				logger.info(`getPaged() ${model.constructor.table} - filters ${JSON.stringify(filters)} - sort ${JSON.stringify(sort)}`);

			let page = 0;
			let total = 0;

			await this.mongo.makeQuery(model, async collection => {

				const cursor = collection
					.find(filters, {
						...params.hint && { hint: params.hint },
						...params.readPreference && { readPreference: params.readPreference },
						...getCommentOption()
					});

				if(sort)
					cursor.sort(sort); // before project(), could need a field to sort()

				if(project)
					cursor.project(project);

				cursor.batchSize(batchSize);

				let pageItems = [];

				for await (const item of cursor) {

					total++;
					pageItems.push(ObjectIdHelper.mapIdForClient(item));

					if(pageItems.length === batchSize) {
						page++;
						await callback.call(null, pageItems, page, batchSize);
						pageItems = [];
					}
				}

				if(pageItems.length) {
					page++;
					await callback.call(null, pageItems, page, batchSize);
					pageItems = [];
				}
			});

			return {
				total,
				batchSize,
				pages: page
			};

		} catch(err) {
			throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);
		}
	}

	/**
	 * Insert/update one element into the database
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @param {MongoDocument} item item
	 * @param {MongoDocument} setOnInsert Default Values for Insert items
	 * @param {object} options An additional options for the save operation
	 * @returns {Promise<string>} The created/updated document ID
	 */
	async save(model, item, setOnInsert, options = {}) {

		if(!model)
			throw new MongoDBError('Invalid or empty model', MongoDBError.codes.INVALID_MODEL);

		const mongoItem = ObjectIdHelper.ensureObjectIdsForWrite(model, item);

		const filters = MongoDBFilters.parseFilters(UniqueMatcher.getUniqueValueForItem(model, mongoItem), model);

		try {

			const { _id, dateCreated, dateModified, ...setData } = mongoItem; // Remove to prevent upsert errors

			const defaults = SetOnInsertParser.parse(setOnInsert, setData); // Remove to prevent upsert errors using default values

			const operationGroupedValues = this.groupByWriteOperation(setData, {
				...!options.skipAutomaticSetModifiedData && {
					$currentDate: { dateModified: true }
				},
				$setOnInsert: { dateCreated: prepareDateCreated(dateCreated), ...defaults }
			});

			/** @type {{ value: import('mongodb').WithId<MongoDocument>}} */
			const res = await this.mongo.makeQuery(model, collection => collection
				.findOneAndUpdate(filters, operationGroupedValues, {
					upsert: true,
					includeResultMetadata: true, // driver v6 defaults to returning the document only
					...getCommentOption()
				}));

			return res.value ? res.value._id.toString() : res.lastErrorObject.upserted?.toString();

		} catch(err) {
			throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);
		}
	}

	/**
	 * Inserts data into the database
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @param {MongoDocument} item item
	 * @returns {Promise<string>} ID of the object inserted
	 */
	async insert(model, item) {

		if(!model)
			throw new MongoDBError('Invalid or empty model', MongoDBError.codes.INVALID_MODEL);

		try {

			const mongoItem = {
				...ObjectIdHelper.ensureObjectIdsForWrite(model, item),
				dateCreated: prepareDateCreated(item.dateCreated)
			};

			const res = await this.mongo.makeQuery(model, collection => collection
				.insertOne(mongoItem, {
					...getCommentOption()
				}));

			return res.insertedId.toString();

		} catch(err) {
			throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);
		}
	}

	/**
	 * Updates data into the database
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @param {MongoDocument|Array<MongoDocument} values values to apply
	 * @param {import('mongodb').UpdateFilter} filters mongodb filters
	 * @param {import('mongodb').UpdateOptions} options mongodb options
	 * @returns {Promise<number>} The amount of documents updated
	 */
	async update(model, values, filters, options = {}) {

		if(!model)
			throw new MongoDBError('Invalid or empty model', MongoDBError.codes.INVALID_MODEL);

		try {

			const {
				updateData,
				updateMethod,
				formattedFilters,
				...extraParams
			} = this.formatDataToUpdate(model, values, options, filters);

			/** @type {import('mongodb').UpdateResult} */
			const res = await this.mongo.makeQuery(model, collection => collection[updateMethod](formattedFilters, updateData, {
				...getCommentOption(),
				...extraParams
			}));

			return res.modifiedCount;

		} catch(err) {
			throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);
		}
	}

	/**
	 * Formats records to update
	 * @param {Model} model - The model to apply the query to.
	 * @param {Array|Object} values - Values to update.
	 * @param {Object} [options] - Extra parameters to format the query.
	 * @param {object|array<object>} filters Filters to apply to the query
	 * @returns The formatted update data, method, formatted filters, and extra parameters.
	 */
	formatDataToUpdate(model, values, options, filters) {

		const operationData = Array.isArray(values) ? [...values] : [values];

		const { updateOne, skipAutomaticSetModifiedData, ...extraParams } = options || {};

		if(!skipAutomaticSetModifiedData) {
			operationData.push({
				$set: {
					dateModified: new Date()
				}
			});
		}

		const operationGroupedValues = Array.isArray(values)
			? operationData.map(value => this.formatPipelineStage(value))
			: this.groupByWriteOperation(...operationData);

		const updateData = Array.isArray(operationGroupedValues)
			? operationGroupedValues.map(value => this.getUpdateData(model, value))
			: this.getUpdateData(model, operationGroupedValues);

		const updateMethod = updateOne ? 'updateOne' : 'updateMany';

		const formattedFilters = MongoDBFilters.parseFilters(ObjectIdHelper.ensureObjectIdsForWrite(model, filters || {}), model);

		return {
			updateData,
			updateMethod,
			formattedFilters,
			...extraParams
		};
	}

	/**
	 *
	 * @private
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @param {object} operationGroupedValues
	 * @returns {object}
	 */
	getUpdateData(model, operationGroupedValues) {
		return Object.entries(operationGroupedValues)
			.reduce((updateData, [operation, operationValues]) => ({
				...updateData,
				[operation]: ObjectIdHelper.ensureObjectIdsForWrite(model, operationValues)
			}), {});
	}

	/**
	 * Multi insert items into the database
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @param {MongoDocument[]} items items
	 * @param {object} options
	 * @returns {Promise<string[]>} true/false
	 */
	async multiInsert(model, items, options = {}) {

		if(!model)
			throw new MongoDBError('Invalid or empty model', MongoDBError.codes.INVALID_MODEL);

		if(!Array.isArray(items))
			throw new MongoDBError('Items must be an Array', MongoDBError.codes.INVALID_ITEM);

		if(!items.length)
			throw new MongoDBError('Items must not be empty', MongoDBError.codes.INVALID_ITEM);

		const mongoItems = items.map(item => ({
			...ObjectIdHelper.ensureObjectIdsForWrite(model, item),
			dateCreated: prepareDateCreated(item.dateCreated)
		}));

		let indexesWithError = [];
		let indexesAndIds = [];

		try {

			const res = await this.mongo.makeQuery(model, collection => collection
				.insertMany(mongoItems, {
					ordered: false,
					...getCommentOption()
				}));

			/**
				res.insertedIds: {
					'0': new ObjectId("64074bbbcd9d737d71f0465b"),
					'1': new ObjectId("64074bbbcd9d737d71f0465c"),
					'2': new ObjectId("64074bbbcd9d737d71f0465d")
				}
			*/

			indexesAndIds = Object.entries(res.insertedIds)
				.map(([index, _id]) => ({ index: Number(index), _id }));

		} catch(err) {

			const isDuplicateError = err.message.includes('E11000 duplicate key error collection');
			if(!isDuplicateError || options.failOnDuplicateErrors)
				throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);

			logger.error(`MongoDB Error multiInsert(): ${err.message}`);

			// Driver v5+ removed the raw `.result.result`. BulkWriteResult.insertedIds is now
			// an object keyed by insertion index ({ '0': ObjectId, ... }) and writeErrors is
			// always an array, set by MongoBulkWriteError as `error.writeErrors ?? []`.
			const insertedIdsMap = err.result?.insertedIds || {};
			const writeErrors = [].concat(err.writeErrors || []);

			indexesAndIds = Object.entries(insertedIdsMap)
				.map(([index, _id]) => ({ index: Number(index), _id }));

			indexesWithError = writeErrors.map(({ index }) => index);
		}

		return indexesAndIds
			.filter(({ index }) => !indexesWithError.includes(index))
			.map(({ index, _id }) => ObjectIdHelper.mapIdForClient({
				...items[index],
				dateCreated: mongoItems[index].dateCreated,
				_id
			}));
	}

	/**
	 * Multi insert/update items into the database
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @param {MongoDocument[]} items items
	 * @param {MongoDocument} setOnInsert Default Values for Insert items
	 * @param {object} options An additional options for the multiSave operation
	 * @returns {Promise<boolean>} true/false
	 */
	async multiSave(model, items, setOnInsert, options = {}) {

		if(!model)
			throw new MongoDBError('Invalid or empty model', MongoDBError.codes.INVALID_MODEL);

		if(!Array.isArray(items))
			throw new MongoDBError('Items must be an Array', MongoDBError.codes.INVALID_ITEM);

		if(!items.length)
			throw new MongoDBError('Items must not be empty', MongoDBError.codes.INVALID_ITEM);

		const bulkItems = items.map(item => {

			const mongoItem = ObjectIdHelper.ensureObjectIdsForWrite(model, item);

			const filters = MongoDBFilters.parseFilters(UniqueMatcher.getUniqueValueForItem(model, mongoItem), model);

			const { _id, dateCreated, dateModified, ...setData } = mongoItem; // Remove to prevent upsert errors

			const defaults = SetOnInsertParser.parse(setOnInsert, setData); // Remove to prevent upsert errors using default values

			const operationGroupedValues = this.groupByWriteOperation(setData, {
				...!options.skipAutomaticSetModifiedData && {
					$currentDate: { dateModified: true }
				},
				$setOnInsert: { dateCreated: prepareDateCreated(dateCreated), ...defaults }
			});

			return { updateOne: { filter: filters, update: operationGroupedValues, upsert: true } };
		});

		try {

			await this.mongo.makeQuery(model, collection => collection
				.bulkWrite(bulkItems, {
					...getCommentOption()
				}));

			return true;

		} catch(err) {
			throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);
		}

	}

	/**
	 * Multi insert/update items into the database
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @param {UpdateOperation} operations update operations to perform
	 * @param {object} options options for the operation
	 * @param {boolean} options.rawResponse if true, returns detailed bulkWrite result instead of boolean
	 * @returns {Promise<boolean|MultiUpdateRawResponse>} true or the detailed result if rawResponse is true
	*/
	async multiUpdate(model, operations, options = {}) {

		if(!model)
			throw new MongoDBError('Invalid or empty model', MongoDBError.codes.INVALID_MODEL);

		if(!Array.isArray(operations))
			throw new MongoDBError('Operations must be an Array', MongoDBError.codes.INVALID_ITEM);

		if(!operations.length)
			throw new MongoDBError('Operations must not be empty', MongoDBError.codes.INVALID_ITEM);

		const { rawResponse = false } = options;

		const bulkItems = operations.map(({ filter, data, options: operationOptions }) => {

			if(!data || !Object.keys(data).length)
				throw new MongoDBError('Every operation must have data to update', MongoDBError.codes.INVALID_ITEM);

			const {
				updateData,
				updateMethod,
				formattedFilters,
				...extraParams
			} = this.formatDataToUpdate(model, data, operationOptions, filter);

			if(!Object.keys(formattedFilters).length)
				throw new MongoDBError('Every operation must have filters to apply', MongoDBError.codes.INVALID_ITEM);

			return {
				[updateMethod]: {
					filter: formattedFilters,
					update: updateData,
					...extraParams
				}
			};
		});

		try {

			const bulkWriteResult = await this.mongo.makeQuery(model, collection => collection
				.bulkWrite(bulkItems, {
					// Unordered only when the detailed response is requested: an ordered bulk stops at the first
					// write error, so the following operations are never executed and can't get an honest verdict
					...rawResponse && { ordered: false },
					...getCommentOption()
				}));

			return rawResponse ? this.formatMultiUpdateRawResponse(operations, bulkWriteResult) : true;

		} catch(err) {

			const failedBulkWriteResult = rawResponse && this.getFailedBulkWriteResult(err);

			if(failedBulkWriteResult)
				return this.formatMultiUpdateRawResponse(operations, failedBulkWriteResult);

			throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);
		}

	}

	/**
	 * Builds the detailed multiUpdate response from a bulkWrite result, resolved or partial
	 * @param {UpdateOperation[]} operations The operations received by multiUpdate()
	 * @param {import('mongodb').BulkWriteResult} bulkWriteResult The bulkWrite result
	 * @returns {MultiUpdateRawResponse} The detailed result
	 */
	formatMultiUpdateRawResponse(operations, bulkWriteResult) {

		const writeErrors = bulkWriteResult.getWriteErrors();
		const writeConcernError = bulkWriteResult.getWriteConcernError();

		return {
			success: !writeErrors.length && !writeConcernError,
			modifiedCount: bulkWriteResult.modifiedCount,
			matchedCount: bulkWriteResult.matchedCount,
			upsertedCount: bulkWriteResult.upsertedCount,
			insertedCount: bulkWriteResult.insertedCount,
			deletedCount: bulkWriteResult.deletedCount,
			writeErrors,
			writeConcernErrors: writeConcernError ? [writeConcernError] : [],
			operations: operations.map((operation, index) => {

				const operationErrors = writeErrors.filter(writeError => writeError.index === index);

				return {
					index,
					filter: operation.filter,
					data: operation.data,
					options: operation.options,
					success: !operationErrors.length,
					errors: operationErrors
				};
			})
		};
	}

	/**
	 * Gets the partial bulkWrite result of a rejected bulkWrite, only when the server reported write errors.
	 * A driver error raised mid-bulk (connection, timeout) is also wrapped in a MongoBulkWriteError, but it
	 * carries no write error to report, so it must keep being thrown
	 * @param {Error} error The error thrown by bulkWrite()
	 * @returns {import('mongodb').BulkWriteResult|undefined} The partial result, if the error reports write errors
	 */
	getFailedBulkWriteResult(error) {

		if(!(error instanceof MongoBulkWriteError))
			return;

		const { result: bulkWriteResult } = error;

		if(!bulkWriteResult.getWriteErrors().length && !bulkWriteResult.getWriteConcernError())
			return;

		return bulkWriteResult;
	}

	/**
	 * Removes an item from the database
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @param {MongoDocument} item item
	 * @returns {Promise<boolean>} true/false
	 */
	async remove(model, item) {

		if(!model)
			throw new MongoDBError('Invalid or empty model', MongoDBError.codes.INVALID_MODEL);

		const mongoItem = ObjectIdHelper.ensureObjectIdsForWrite(model, item);

		const filters = MongoDBFilters.parseFilters(UniqueMatcher.getUniqueValueForItem(model, mongoItem), model);

		try {

			const res = await this.mongo.makeQuery(model, collection => collection
				.deleteOne(filters, {
					...getCommentOption()
				}));

			return res.deletedCount === 1;

		} catch(err) {
			throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);
		}

	}

	/**
	 * Multi remove items from the database
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @param {object} filter mongodb filter
	 * @returns {Promise<number>} deleted count
	 */
	async multiRemove(model, filter) {

		if(!model)
			throw new MongoDBError('Invalid or empty model', MongoDBError.codes.INVALID_MODEL);

		const mongoItem = ObjectIdHelper.ensureObjectIdsForWrite(model, filter);

		const filters = MongoDBFilters.parseFilters(mongoItem, model);

		try {

			const res = await this.mongo.makeQuery(model, collection => collection
				.deleteMany(filters, {
					...getCommentOption()
				}));

			return res.deletedCount;

		} catch(err) {
			throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);
		}

	}

	/**
	 * Get the paginated totals from latest get query.
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @param {object} params Parameters to match documents.
	 * @param {number} params.limit Sets the max amount of matching documents to count. Defaults to count all matching documents. This will be ignored if no filter is provided.
	 * @returns {Promise<GetTotalsResult>} total, page size, pages and page from the results.
	 */
	async getTotals(model, filter, params = {}) {

		if(!model)
			throw new MongoDBError('Invalid or empty model', MongoDBError.codes.INVALID_MODEL);

		const {
			length,
			filters: paramsFilters = {},
			limit = this.config.limit,
			page = 0,
			hint,
			readPreference: totalsReadPreference
		} = model.totalsParams || {};

		if(length === 0)
			return { total: 0, pages: 0 };

		const parsedFilters = MongoDBFilters.parseFilters(ObjectIdHelper.ensureObjectIdsForWrite(model, filter), model);

		const filters = Object.keys(parsedFilters).length ? parsedFilters : paramsFilters;

		try {

			/* istanbul ignore next */
			if(process.env.MONGODB_DEBUG)
				logger.info(`getTotals() ${model.constructor.table} - filters ${JSON.stringify(filters)} - params ${JSON.stringify(params)}`);

			/**
			 *  length es la cantidad de documentos que devolvió el find() con los filtros y paginado
			 *  limit es la cantidad de registros por pagina que se solicitó
			 *  cuando el length es menor que limit, significa que "es la ultima pagina"
			 *  cuando es la ultima página se puede deducir el total sin necesidad de hacer la query...
			 *  se pueden multiplicar el limit por las paginas "anteriores" y luego sumar el length
			 *
			 *  escenario 1 { length: 10, limit: 20, page: 7 }
			 * 	=> (6 {page-1} * 20 {limit}) + 10 {length} = 130 {total}
			 *  escenario 2 { length: 1, limit: 60, page: 450 }
			 * 	=> (449 {page-1} * 60 {limit}) + 1 {length} = 26941 {total}
			 */

			let total;

			if(length && page > 0 && length < limit)
				total = ((page - 1) * limit) + length;
			else if(Object.keys(filters).length) {
				const readPreference = params?.readPreference || totalsReadPreference;

				total = await this.mongo.makeQuery(model, collection => collection
					.countDocuments(filters, {
						...getCommentOption(),
						...params?.limit && { limit: params.limit },
						...(hint || params?.hint) && { hint: params.hint || hint },
						...readPreference && { readPreference }
					}));
			} else {

				// db.collection.estimatedDocumentCount() does not take a query filter and instead uses metadata to return the count for a collection.
				// https://www.mongodb.com/docs/manual/reference/method/db.collection.estimatedDocumentCount/

				const readPreference = params?.readPreference || totalsReadPreference;

				total = await this.mongo.makeQuery(model, collection => collection
					.estimatedDocumentCount({
						...getCommentOption(),
						...readPreference && { readPreference }
					}));
			}

			const result = {
				total,
				pageSize: limit,
				pages: Math.ceil(total / limit),
				page
			};

			return result;

		} catch(err) {
			throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);
		}
	}

	/**
	 * Increment values in registry
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @param {object} filters unique filters
	 * @param {object} incrementData Values to Increment
	 * @param {object} setData Data to Add
	 * @returns {Promise<MongoDocument>} Registry updated
	 */
	async increment(model, filter, incrementData, setData) {

		if(!model)
			throw new MongoDBError('Invalid or empty model', MongoDBError.codes.INVALID_MODEL);

		const mongoItem = ObjectIdHelper.ensureObjectIdsForWrite(model, filter);

		const filters = MongoDBFilters.parseFilters(UniqueMatcher.getUniqueValueForItem(model, mongoItem), model);

		const increments = IncrementValidator.validate(incrementData);

		try {

			const res = await this.mongo.makeQuery(model, collection => collection
				.findOneAndUpdate(filters, {
					$inc: increments,
					$set: {
						...setData,
						dateModified: new Date()
					}
				}, {
					upsert: false,
					returnDocument: 'after', // returns the document after applying the $inc
					includeResultMetadata: true, // driver v6 defaults to returning the document only
					...getCommentOption()
				}));

			return res.value;
		} catch(err) {
			throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);
		}
	}

	/**
	 * Get the indexes of the model collection
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @returns {Promise<MongoDocument[]>} An array with the indexes
	 */
	async getIndexes(model) {

		if(!model)
			throw new MongoDBError('Invalid or empty model', MongoDBError.codes.INVALID_MODEL);

		try {

			const indexes = await this.mongo.makeQuery(model, collection => collection
				.indexes({
					...getCommentOption()
				}));

			return indexes;

		} catch(err) {
			throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);
		}
	}

	/**
	 * Creates the received indexes into the model collection
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @param {Array<import('mongodb').IndexDescription>} indexes An array with the indexes to create
	 * @returns {Promise<boolean>} true/false
	 */
	async createIndexes(model, indexes) {

		if(!model)
			throw new MongoDBError('Invalid or empty model', MongoDBError.codes.INVALID_MODEL);

		validateIndexes(indexes);

		try {

			const result = await this.mongo.makeQuery(model, collection => collection
				.createIndexes(indexes, {
					...getCommentOption()
				}));

			return !!result.length;

		} catch(err) {
			throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);
		}
	}

	/**
	 * Creates the received index into the model collection
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @param {import('mongodb').IndexDescription} index index object
	 * @returns {Promise<boolean>} true/false
	 */
	createIndex(model, index) {
		return this.createIndexes(model, [index]);
	}

	/**
	 * Drops an index from the model collection by index name
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @param {string} indexName index name
	 * @returns {Promise<boolean>} true/false
	 */
	async dropIndex(model, indexName) {

		if(!model)
			throw new MongoDBError('Invalid or empty model', MongoDBError.codes.INVALID_MODEL);

		if(typeof indexName !== 'string')
			throw new MongoDBError('Invalid index name: Should exist and must be a string', MongoDBError.codes.INVALID_INDEX);

		try {

			const result = await this.mongo.makeQuery(model, collection => collection
				.dropIndex(indexName, {
					...getCommentOption()
				}));

			return !!result.ok;

		} catch(err) {
			throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);
		}

	}

	/**
	 * Drops multiple indexes from the model collection by index name
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @param {string[]} indexNames An array with the names of the indexes
	 * @returns {Promise<boolean>} true/false
	 */
	async dropIndexes(model, indexNames) {

		if(!model)
			throw new MongoDBError('Invalid or empty model', MongoDBError.codes.INVALID_MODEL);

		if(!Array.isArray(indexNames))
			throw new MongoDBError('Invalid indexes names: Should exist and must be an array', MongoDBError.codes.INVALID_INDEX);

		const results = await Promise.all(indexNames.map(indexName => this.dropIndex(model, indexName)));

		// Returns true only when all the results are true otherwise returns false
		return results.every(result => !!result);
	}

	/**
	 * Drops the database of the current `config`
	 * @returns {Promise<boolean>} true/false
	 */
	async dropDatabase() {

		try {

			const result = await this.mongo.dropDatabase();

			return !!result;

		} catch(err) {
			throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);
		}
	}

	/**
	 * Drops a collection from the database of the current `config`
	 * @returns {Promise<boolean>} true/false
	 */
	async dropCollection(collection) {

		try {

			const result = await this.mongo.dropCollection(collection);

			return !!result;

		} catch(err) {
			throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);
		}
	}

	/**
	 * Delete all documents from a collection from the database of the current `config`
	 * @param {object} filter mongodb filter
	 * @returns {Promise<integer>} Count of deleted documents
	 */
	async deleteAllDocuments(collection, filter) {

		try {

			const { deletedCount } = await this.mongo.deleteAllDocuments(collection, filter);

			return deletedCount;

		} catch(err) {
			throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);
		}
	}

	/**
	 * Use aggregates operations on the model collection
	 * @async
	 * @param {import('@janiscommerce/model')} model Model instance
	 * @param {object[]} stages An array with the pipe's stages to execute (in order to be executed)
	 * @param {object{}} options An object with options
	 * @returns {Promise<MongoDocument[]>} Computed results
	 */
	async aggregate(model, stages, options = {}) {

		if(!model)
			throw new MongoDBError('Invalid or empty model', MongoDBError.codes.INVALID_MODEL);

		if(!Array.isArray(stages))
			throw new MongoDBError('Invalid aggregation pipes. It must be an array of objects', MongoDBError.codes.INVALID_STAGES);

		const mongoStages = stages.map(pipe => Object.entries(pipe).reduce((acum, [key, value]) => {
			acum[key] = ObjectIdHelper.ensureObjectIdsForWrite(model, value);
			return acum;
		}, {}));

		try {

			/* istanbul ignore next */
			if(process.env.MONGODB_DEBUG)
				logger.info(`aggregate() ${model.constructor.table} - filters ${JSON.stringify(mongoStages)} - options ${JSON.stringify(options)}`);

			const res = await this.mongo.makeQuery(model, collection => collection
				.aggregate(mongoStages, {
					...getCommentOption(),
					...options
				}).toArray());

			return res.map(item => ObjectIdHelper.mapIdForClient(item));

		} catch(err) {
			throw new MongoDBError(err, MongoDBError.codes.MONGODB_INTERNAL_ERROR);
		}
	}

	/**
	 * @private
	 */
	formatPipelineStage(pipeline) {

		const everyStage = Object.entries(pipeline);

		if(everyStage.every(([key]) => !key.startsWith('$')))
			return this.groupByWriteOperation(pipeline, {});

		if(everyStage.length > 1)
			throw new MongoDBError('Can only be one stage per pipeline', MongoDBError.codes.INVALID_STAGES);

		const [[op, value]] = everyStage;

		return {
			[op]: value
		};
	}

	/**
	 * @private
	 */
	groupByWriteOperation(values, initialValues = {}) {
		return Object.entries(values)
			.reduce((acum, [key, value]) => {

				const includedOp = key.startsWith('$');
				const op = key.startsWith('$') ? key : '$set';

				const { [op]: current } = acum;

				return {
					...acum,
					[op]: {
						...current,
						...(includedOp ? value : { [key]: value })
					}
				};
			}, initialValues);
	}

	/**
	 * Returns a function to validate mongoDB id type
	 * @returns {Function}
	 */
	get idStruct() {
		return struct('objectId');
	}
};

/**
 * MongoDB's ObjectId constructor, re-exported for convenience
 * @type {typeof import('mongodb').ObjectId}
 */
module.exports.ObjectId = ObjectId;
