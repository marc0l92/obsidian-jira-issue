import { Platform } from 'obsidian'
import { AVATAR_RESOLUTION, EAuthenticationTypes, IJiraIssueAccountSettings } from '../interfaces/settingsInterfaces'
import { ESprintState, IJiraAutocompleteField, IJiraBoard, IJiraDevStatus, IJiraField, IJiraIssue, IJiraSearchResults, IJiraSprint, IJiraStatus, IJiraUser } from '../interfaces/issueInterfaces'
import { SettingsData } from "../settings"
import https from 'https'
import fs from 'fs'

interface RequestOptions {
    method: string
    path: string
    path2025?: string
    queryParameters?: URLSearchParams
    queryParameters2025?: URLSearchParams
    account?: IJiraIssueAccountSettings
    noBasePath?: boolean
    body?: any
}

function createHttpsAgent(account: IJiraIssueAccountSettings): https.Agent {

    // Non-MTLS accounts: standard HTTPS agent
    if (account.authenticationType !== EAuthenticationTypes.MTLS) {
        return new https.Agent({
            rejectUnauthorized: true,
            minVersion: "TLSv1.2",
        });
    }

    let ca: Buffer | undefined;
    let cert: Buffer | undefined;
    let key: Buffer | undefined;

    // Load CA certificate (optional)
    try {
        if (account.customCaPath?.trim()) {
            ca = fs.readFileSync(account.customCaPath.trim());
        }
    } catch (err) {
        console.error("Failed loading CA:", err);
    }

    // Load client certificate
    try {
        if (account.clientCertPath?.trim()) {
            cert = fs.readFileSync(account.clientCertPath.trim());
        }
    } catch (err) {
        console.error("Failed loading client cert:", err);
    }

    // Load client key
    try {
        if (account.clientKeyPath?.trim()) {
            key = fs.readFileSync(account.clientKeyPath.trim());
        }
    } catch (err) {
        console.error("Failed loading client key:", err);
    }

    // Return secure MTLS agent
    return new https.Agent({
        ca,
        cert,
        key,
        passphrase: account.clientKeyPassphrase || undefined,
        requestCert: true,
        rejectUnauthorized: true,
        minVersion: "TLSv1.2",
    });
}


function getMimeType(imageBuffer: ArrayBuffer | Buffer): string {
    // Convert Node Buffer → Uint8Array
    let bytes: Uint8Array;

    if (imageBuffer instanceof Buffer) {
        bytes = imageBuffer.subarray(0, 4);
    } else {
        bytes = new Uint8Array(imageBuffer.slice(0, 4));
    }

    const hex = Array.from(bytes)
        .map(b => b.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();

    switch (hex) {
        case '89504E47':
            return 'image/png';
        case '47494638':
            return 'image/gif';
        case 'FFD8FFDB':
        case 'FFD8FFE0':
        case 'FFD8FFE1':
            return 'image/jpeg';
        case '3C737667':
        case '3C3F786D':
            return 'image/svg+xml';
        default:
            SettingsData.logImagesFetch && console.error('Image mimeType not found:', hex);
            return null;
    }
}


function bufferBase64Encode(b: ArrayBuffer | Buffer) {
    let buf: Buffer;

    if (b instanceof Buffer) {
        buf = b;
    } else {
        buf = Buffer.from(new Uint8Array(b));
    }

    // Mobile uses btoa
    if (Platform.isMobileApp) {
        return btoa(buf.toString("binary"));
    }

    // Desktop uses native base64
    return buf.toString("base64");
}


function base64Encode(s: string) {
    if (Platform.isMobileApp) {
        // Mobile will not have Buffer
        return btoa(unescape(encodeURIComponent(s)));
    }

    // Desktop (Node) — safe UTF-8 base64
    return Buffer.from(s, 'utf8').toString('base64');
}


function buildUrl(host: string, requestOptions: RequestOptions, use2025Api: boolean): string {
    const basePath = requestOptions.noBasePath ? '' : SettingsData.apiBasePath
    // Normalize URL parts to prevent double slashes
    const normalizedHost = host.endsWith('/') ? host.slice(0, -1) : host
    const normalizedBasePath = basePath ? (basePath.startsWith('/') ? basePath : '/' + basePath) : ''
    const path = (use2025Api && requestOptions.path2025) ? requestOptions.path2025 : requestOptions.path
    const normalizedPath = path.startsWith('/') ? path : '/' + path

    const url = new URL(`${normalizedHost}${normalizedBasePath}${normalizedPath}`)
    const queryParameters = use2025Api ? requestOptions.queryParameters2025 : requestOptions.queryParameters
    if (queryParameters) {
        url.search = queryParameters.toString()
    }
    return url.toString()
}

function buildHeaders(account: IJiraIssueAccountSettings): Record<string, string> {
    const requestHeaders: Record<string, string> = {
        'User-Agent': 'obsidian-jira-issue-plugin',
        'X-Atlassian-Token': 'no-check',
        'Accept': 'application/json',
    }
    if (account.authenticationType === EAuthenticationTypes.BASIC || account.authenticationType === EAuthenticationTypes.CLOUD) {
        requestHeaders['Authorization'] = 'Basic ' + base64Encode(`${account.username}:${account.password}`)
    } else if (account.authenticationType === EAuthenticationTypes.BEARER_TOKEN) {
        requestHeaders['Authorization'] = `Bearer ${account.bareToken}`
    }
    return requestHeaders
}

function isJsonResponse(response: any): boolean {
    const ct = response?.headers?.['content-type'];
    return typeof ct === 'string' && ct.includes('json') && response.json !== undefined;
}

function isTextResponse(response: any): boolean {
    const ct = response?.headers?.['content-type'];
    return typeof ct === 'string' && ct.includes('text') && response.text !== undefined;
}


async function sendRequest(requestOptions: RequestOptions): Promise<any> {
    let response: any
    if (requestOptions.account) {
        response = await sendRequestWithAccount(requestOptions.account, requestOptions)

        if (response.status === 200 && isJsonResponse(response)) {
            return { ...response.json, account: requestOptions.account }
        }
    } else {
        for (let i = 0; i < SettingsData.accounts.length; i++) {
            const account = SettingsData.accounts[i]
            response = await sendRequestWithAccount(account, requestOptions)

            if (response.status === 200 && isJsonResponse(response)) {
                return { ...response.json, account: account }
            } else if (Math.floor(response.status / 100) !== 4) {
                break
            }
        }
    }

    if (response && response.headers && isJsonResponse(response) && response.json.errorMessages) {
        throw new Error(response.json.errorMessages.join('\n'))
    } else if (response && response.status) {
        let errorMsg
        switch (response.status) {
            case 400:
                throw new Error(`Bad Request: The query is not valid`);
            case 401:
                throw new Error(`Unauthorized: Please check your authentication credentials`);
            case 403:
                throw new Error(`Forbidden: You don't have permission to access this resource. Check your API token permissions and Jira project access.`);
            case 404:
                throw new Error(`Not Found: Issue does not exist`);
            case 410:
                throw new Error(`Missing API: Activate the 2025 search api in the Jira Issue account settings`);
        
            default:
                // JSON error format from Jira
                if (isJsonResponse(response) && response.json?.message) {
                    errorMsg = response.json.message;
        
                // HTML login pages returned instead of JSON
                } else if (isTextResponse(response)) {
                    const lower = response.text.toLowerCase();
        
                    if (
                        lower.includes('<title>log in') ||
                        lower.includes('<title>login') ||
                        lower.includes('atlassian account') ||
                        lower.includes('auth') ||
                        lower.includes('signin') ||
                        lower.includes('sign in')
                    ) {
                        errorMsg = 'Login required';
                    } else {
                        errorMsg = `HTTP ${response.status}`;
                    }
        
                } else {
                    errorMsg = `HTTP ${response.status}`;
                }
        
                throw new Error(`Jira API ${response.status} Error: ${errorMsg}`);
        }
        
    } else {
        throw new Error(response as any)
    }
}

async function sendRequestWithAccount(account: IJiraIssueAccountSettings, requestOptions: RequestOptions): Promise<any> {
    return new Promise((resolve, reject) => {
        const urlString = buildUrl(account.host, requestOptions, account.use2025Api);
        const urlObj = new URL(urlString);

        const agent = createHttpsAgent(account);

        const req = https.request({
            hostname: urlObj.hostname,
            port: urlObj.port || 443,
            path: urlObj.pathname + urlObj.search,
            method: requestOptions.method,
        
            servername: urlObj.hostname,
            agent: agent,
        }, (res) => {
        
            let data: Uint8Array[] = [];

            res.on('data', chunk => data.push(chunk));

            res.on('end', () => {
                const buffer = Buffer.concat(data);
                const text = buffer.toString("utf-8");

                // Build a response object that looks like Obsidian's requestUrl
                const response = {
                    status: res.statusCode,
                    headers: Object.fromEntries(
                        Object.entries(res.headers).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v.join(',') : v])
                    ),
                    text: text,
                    json: (() => {
                        try { return JSON.parse(text); }
                        catch { return undefined; }
                    })(),
                    arrayBuffer: buffer,
                };
                // If for some reason you need debugging added for RAW server response,  here you go. 
                //console.log("MTLS RESPONSE RAW:", res.statusCode, text);   
                resolve(response);
            });
        });

        req.on('error', (e) => {
            reject(e);
        });

        let requestBody: Buffer | null = null;

        if (requestOptions.body !== undefined && requestOptions.body !== null) {
            if (typeof requestOptions.body === "string") {
                requestBody = Buffer.from(requestOptions.body, "utf8");
            } else if (requestOptions.body instanceof Buffer) {
                requestBody = requestOptions.body;
            } else {
                // Assume JSON object
                const json = JSON.stringify(requestOptions.body);
                requestBody = Buffer.from(json, "utf8");
                req.setHeader("Content-Type", "application/json");
            }
        
            req.setHeader("Content-Length", requestBody.length);
            req.write(requestBody);
        }
        
        req.end();
        
    });
}

async function preFetchImage(account: IJiraIssueAccountSettings, url: string): Promise<string> {
    // Pre fetch only images hosted on the Jira server
    if (!url.startsWith(account.host)) {
        return url
    }


    let response: any;
    try {
        const agent = createHttpsAgent(account);
        const urlObj = new URL(url);
    
        response = await new Promise((resolve, reject) => {
            const req = https.request(
                {
                    hostname: urlObj.hostname,
                    port: urlObj.port || 443,
                    path: urlObj.pathname + urlObj.search,
                    method: "GET",
                    headers: buildHeaders(account),
                    agent: agent,
                },
                (res) => {
                    let chunks: Buffer[] = [];
    
                    res.on("data", (chunk) => chunks.push(chunk));
    
                    res.on("end", () => {
                        const buffer = Buffer.concat(chunks);
    
                        resolve({
                            status: res.statusCode,
                            headers: res.headers,
                            arrayBuffer: buffer,
                            text: buffer.toString("utf8"),
                        });
                    });
                }
            );
    
            req.on("error", reject);
            req.end();
        });
    
        SettingsData.logImagesFetch &&
            console.info("JiraIssue:HTTPSFetchImage:", { url, response });
    } catch (errorResponse) {
        SettingsData.logImagesFetch &&
            console.warn("JiraIssue:HTTPSFetchImage error:", { url, errorResponse });
        response = errorResponse;
    }
    

    if (response.status === 200) {
        const mimeType = getMimeType(response.arrayBuffer)
        if (mimeType) {
            return `data:${mimeType};base64,` + bufferBase64Encode(response.arrayBuffer)
        }
    }
    return null
}

async function fetchIssueImages(issue: IJiraIssue) {
    if (issue.fields) {
        if (issue.fields.issuetype && issue.fields.issuetype.iconUrl) {
            issue.fields.issuetype.iconUrl = await preFetchImage(issue.account, issue.fields.issuetype.iconUrl)
        }
        if (issue.fields.reporter) {
            issue.fields.reporter.avatarUrls[AVATAR_RESOLUTION] = await preFetchImage(issue.account, issue.fields.reporter.avatarUrls[AVATAR_RESOLUTION])
        }
        if (issue.fields.assignee && issue.fields.assignee.avatarUrls && issue.fields.assignee.avatarUrls[AVATAR_RESOLUTION]) {
            issue.fields.assignee.avatarUrls[AVATAR_RESOLUTION] = await preFetchImage(issue.account, issue.fields.assignee.avatarUrls[AVATAR_RESOLUTION])
        }
        if (issue.fields.priority && issue.fields.priority.iconUrl) {
            issue.fields.priority.iconUrl = await preFetchImage(issue.account, issue.fields.priority.iconUrl)
        }
    }
}

export default {

    async request(
        method: string,
        path: string,
        options: { body?: any, account?: IJiraIssueAccountSettings } = {}
    ): Promise<any> {
        return await sendRequest({
            method: method,
            path: path,
            body: options.body ?? null,
            account: options.account ?? null,
        });
    },

    async getIssue(issueKey: string, options: { fields?: string[], account?: IJiraIssueAccountSettings } = {}): Promise<IJiraIssue> {
        const opt = {
            fields: options.fields || [],
            account: options.account || null,
        }
        const queryParameters = new URLSearchParams({
            fields: opt.fields.join(','),
        })
        const issue = await sendRequest(
            {
                method: 'GET',
                path: `/issue/${issueKey}`,
                account: opt.account,
                queryParameters: queryParameters,
            }
        ) as IJiraIssue
        await fetchIssueImages(issue)
        return issue
    },

    async getSearchResults(query: string, options: { limit?: number, offset?: number, fields?: string[], account?: IJiraIssueAccountSettings } = {}): Promise<IJiraSearchResults> {
        const opt = {
            fields: options.fields || ['*all'],
            offset: options.offset || 0,
            limit: options.limit || 50,
            account: options.account || null,
        }
        const queryParameters = new URLSearchParams({
            jql: query,
            fields: opt.fields.join(','),
            startAt: opt.offset > 0 ? opt.offset.toString() : '',
            maxResults: opt.limit > 0 ? opt.limit.toString() : '',
        })
        const queryParameters2025 = new URLSearchParams({
            jql: query,
            fields: opt.fields.join(','),
            nextPageToken: opt.offset > 0 ? opt.offset.toString() : '',
            maxResults: opt.limit > 0 ? opt.limit.toString() : '',
        })
        const searchResults = await sendRequest(
            {
                method: 'GET',
                path: '/search',
                path2025: '/search/jql',
                queryParameters: queryParameters,
                queryParameters2025: queryParameters2025,
                account: opt.account,
            }
        ) as IJiraSearchResults
        for (const issue of searchResults.issues) {
            issue.account = searchResults.account
            await fetchIssueImages(issue)
        }
        return searchResults
    },

    async updateStatusColorCache(status: string, account: IJiraIssueAccountSettings): Promise<void> {
        if (status in account.cache.statusColor) {
            return
        }
        const response = await sendRequest(
            {
                method: 'GET',
                path: `/status/${status}`,
            }
        ) as IJiraStatus
        account.cache.statusColor[status] = response.statusCategory.colorName
    },

    async updateCustomFieldsCache(): Promise<void> {
        SettingsData.cache.columns = [];
    
        for (const account of SettingsData.accounts) {
    
            if (account.authenticationType === EAuthenticationTypes.MTLS) {
                console.warn(
                    `JiraIssue: Skipping /field metadata fetch for MTLS account "${account.alias}".`
                );
                continue;
            }
    
            try {
                const response = await sendRequest({
                    method: 'GET',
                    path: `/field`,
                    account: account,
                });
    
                if (!Array.isArray(response)) {
                    console.warn(
                        `JiraIssue: /field did not return an array for account "${account.alias}", skipping.`
                    );
                    continue;
                }
    
                account.cache.customFieldsIdToName = {};
                account.cache.customFieldsNameToId = {};
                account.cache.customFieldsType = {};
    
                for (const field of response) {
                    if (field.custom && field.schema && field.schema.customId) {
                        account.cache.customFieldsIdToName[field.schema.customId] = field.name;
                        account.cache.customFieldsNameToId[field.name] =
                            field.schema.customId.toString();
                        account.cache.customFieldsType[field.schema.customId] = field.schema;
    
                        SettingsData.cache.columns.push(
                            field.schema.customId.toString(),
                            field.name.toUpperCase()
                        );
                    }
                }
    
            } catch (e) {
                console.error(
                    'JiraIssue: Error retrieving custom fields for account:',
                    account.alias,
                    e
                );
            }
        }
    },
    


    // async updateJQLAutoCompleteCache(): Promise<void> {
    // const response = await sendRequest(
    //     {
    //         method: 'GET',
    //         path: `/jql/autocompletedata`,
    //     }
    // ) as IJiraAutocompleteData
    // settingData.cache.jqlAutocomplete = { fields: [], functions: {} }
    // for (const functionData of response.visibleFunctionNames) {
    //     for (const functionType of functionData.types) {
    //         if (functionType in settingData.cache.jqlAutocomplete.functions) {
    //             settingData.cache.jqlAutocomplete.functions[functionType].push(functionData.value)
    //         } else {
    //             settingData.cache.jqlAutocomplete.functions[functionType] = [functionData.value]
    //         }
    //     }
    // }
    // settingData.cache.jqlAutocomplete.fields = response.visibleFieldNames
    // },

    async getJQLAutoCompleteField(fieldName: string, fieldValue: string): Promise<IJiraAutocompleteField> {
        const queryParameters = new URLSearchParams({
            fieldName: fieldName,
            fieldValue: fieldValue,
        })
        return await sendRequest(
            {
                method: 'GET',
                path: `/jql/autocompletedata/suggestions`,
                queryParameters: queryParameters,
            }
        ) as IJiraAutocompleteField
    },

    async testConnection(account: IJiraIssueAccountSettings): Promise<boolean> {
        await sendRequest(
            {
                method: 'GET',
                path: `/project`,
                account: account,
            }
        )
        return true
    },

    async getLoggedUser(account: IJiraIssueAccountSettings = null): Promise<IJiraUser> {
        return await sendRequest(
            {
                method: 'GET',
                path: `/myself`,
                account: account,
            }
        ) as IJiraUser
    },

    async getDevStatus(issueId: string, options: { account?: IJiraIssueAccountSettings } = {}): Promise<IJiraDevStatus> {
        const opt = {
            account: options.account || null,
        }
        const queryParameters = new URLSearchParams({
            issueId: issueId,
        })
        return await sendRequest(
            {
                method: 'GET',
                path: `/rest/dev-status/latest/issue/summary`,
                queryParameters: queryParameters,
                noBasePath: true,
                account: opt.account,
            }
        ) as IJiraDevStatus
    },

    async getBoards(projectKeyOrId: string, options: { limit?: number, offset?: number, account?: IJiraIssueAccountSettings } = {}): Promise<IJiraBoard[]> {
        const opt = {
            offset: options.offset || 0,
            limit: options.limit || 50,
            account: options.account || null,
        }
        const queryParameters = new URLSearchParams({
            projectKeyOrId: projectKeyOrId,
            startAt: opt.offset > 0 ? opt.offset.toString() : '',
            maxResults: opt.limit > 0 ? opt.limit.toString() : '',
        })
        const boards = await sendRequest(
            {
                method: 'GET',
                path: `/rest/agile/1.0/board`,
                queryParameters: queryParameters,
                noBasePath: true,
                account: opt.account,
            }
        )
        if (boards.values && boards.values.length) {
            return boards.values
        }
        return []
    },

    async getSprints(boardId: number, options: { limit?: number, offset?: number, state?: ESprintState[], account?: IJiraIssueAccountSettings } = {}): Promise<IJiraSprint[]> {
        const opt = {
            state: options.state || [],
            offset: options.offset || 0,
            limit: options.limit || 50,
            account: options.account || null,
        }
        const queryParameters = new URLSearchParams({
            state: opt.state.join(','),
            startAt: opt.offset > 0 ? opt.offset.toString() : '',
            maxResults: opt.limit > 0 ? opt.limit.toString() : '',
        })
        const sprints = await sendRequest(
            {
                method: 'GET',
                path: `/rest/agile/1.0/board/${boardId}/sprint`,
                queryParameters: queryParameters,
                noBasePath: true,
                account: opt.account,
            }
        )
        if (sprints.values && sprints.values.length) {
            return sprints.values
        }
        return []
    },

    async getSprint(sprintId: number, options: { account?: IJiraIssueAccountSettings } = {}): Promise<IJiraSprint> {
        const opt = {
            account: options.account || null
        }
        return await sendRequest(
            {
                method: 'GET',
                path: `/rest/agile/1.0/sprint/${sprintId}`,
                noBasePath: true,
                account: opt.account,
            }
        )
    },
}
