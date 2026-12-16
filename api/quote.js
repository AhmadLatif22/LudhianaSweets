import {db,allowMethod,response} from './_lib/server.js';
import {createQuoteHandler} from './_lib/quote-handler.js';
export default createQuoteHandler({db,allowMethod,response});
