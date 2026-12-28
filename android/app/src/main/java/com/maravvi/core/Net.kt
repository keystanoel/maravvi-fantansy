package com.maravvi.core

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.serializer
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/** What went wrong, in words the person can read. [status] is 0 when the server was not reached. */
class ApiError(message: String, val status: Int, val body: JsonObject? = null) : Exception(message)

val AppJson = Json { ignoreUnknownKeys = true; coerceInputValues = true; isLenient = true; explicitNulls = false }

/** Talks to the Maravvi server, and keeps the last answer of every page on the phone for when there is no signal. */
object Net {
    lateinit var base: String
        private set
    lateinit var client: OkHttpClient
        private set
    lateinit var prefs: SharedPreferences
        private set
    private lateinit var dir: File

    /** Added to every request, for example to show that the person is using the app. */
    var headers: () -> Map<String, String> = { emptyMap() }

    /** Told about every answer that is an error, for example when the person was signed out. */
    var onError: (ApiError) -> Unit = {}

    fun init(ctx: Context, server: String) {
        if (::client.isInitialized) return
        base = server.trimEnd('/')
        prefs = ctx.getSharedPreferences("app", Context.MODE_PRIVATE)
        dir = File(ctx.filesDir, "last").apply { mkdirs() }
        client = OkHttpClient.Builder().cookieJar(Jar)
            .connectTimeout(12, TimeUnit.SECONDS).readTimeout(25, TimeUnit.SECONDS).callTimeout(40, TimeUnit.SECONDS)
            .build()
    }

    private object Jar : CookieJar {
        private var all: MutableList<Cookie>? = null
        private fun site() = base.toHttpUrl()
        private fun list() = all ?: (prefs.getStringSet("cookies", emptySet())!!.mapNotNull { Cookie.parse(site(), it) }.toMutableList()).also { all = it }

        @Synchronized override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
            if (url.host != site().host || cookies.isEmpty()) return
            val l = list()
            cookies.forEach { c -> l.removeAll { it.name == c.name && it.path == c.path }; if (c.expiresAt > System.currentTimeMillis()) l.add(c) }
            prefs.edit().putStringSet("cookies", l.map { it.toString() }.toSet()).apply()
        }

        @Synchronized override fun loadForRequest(url: HttpUrl) =
            if (url.host == site().host) list().filter { it.matches(url) && it.expiresAt > System.currentTimeMillis() } else emptyList()

        @Synchronized fun clear() { all = mutableListOf(); prefs.edit().remove("cookies").apply() }
    }

    private fun file(path: String) =
        File(dir, MessageDigest.getInstance("SHA-1").digest(path.toByteArray()).joinToString("") { "%02x".format(it) })

    fun lastAnswer(path: String): String? = runCatching { file(path).takeIf { it.exists() }?.readText() }.getOrNull()

    private fun keep(path: String, text: String) {
        runCatching {
            val f = file(path); val part = File(dir, "${f.name}.${Thread.currentThread().id}.part")
            part.writeText(text)
            if (!part.renameTo(f)) part.delete()
            val files = dir.listFiles().orEmpty()
            if (files.size > 160) files.sortedBy { it.lastModified() }.take(60).forEach { it.delete() }
        }
    }

    /** Forget everything saved for the person who was signed in. */
    fun forget() { Jar.clear(); forgetPages() }

    /** Forget the saved pages only. */
    fun forgetPages() { Memo.clear(); dir.listFiles()?.forEach { it.delete() } }

    private fun call(method: String, path: String, body: String?): String {
        val b = Request.Builder().url("$base/api$path").header("Accept", "application/json")
        headers().forEach { (k, v) -> b.header(k, v) }
        b.method(method, body?.toRequestBody("application/json".toMediaType()) ?: if (method == "GET") null else "{}".toRequestBody("application/json".toMediaType()))
        val (code, text) = try {
            client.newCall(b.build()).execute().use { it.code to it.body.string() }
        } catch (e: IOException) {
            throw ApiError("No connection. Check your internet and try again.", 0)
        }
        if (code !in 200..299) {
            val o = runCatching { AppJson.parseToJsonElement(text) as? JsonObject }.getOrNull()
            throw ApiError((o?.get("error") as? JsonPrimitive)?.contentOrNull ?: "The server could not answer. Try again in a moment.", code, o).also(onError)
        }
        return text
    }

    suspend fun get(path: String, save: Boolean = true): String = withContext(Dispatchers.IO) { call("GET", path, null).also { if (save) keep(path, it) } }

    suspend fun send(method: String, path: String, body: JsonElement? = null): JsonElement = withContext(Dispatchers.IO) {
        val t = call(method, path, body?.toString())
        runCatching { AppJson.parseToJsonElement(t) }.getOrDefault(JsonNull)
    }

    suspend fun post(path: String, body: JsonElement? = null) = send("POST", path, body)

    suspend inline fun <reified T> fetch(path: String, save: Boolean = true): T {
        val t = get(path, save)
        return withContext(Dispatchers.Default) { AppJson.decodeFromString(serializer<T>(), t) }
    }
}

/** Pages already read in this run, so going back shows them at once. */
object Memo {
    private val map = object : LinkedHashMap<String, Any>(32, .75f, true) { override fun removeEldestEntry(e: MutableMap.MutableEntry<String, Any>) = size > 48 }
    @Synchronized fun get(k: String): Any? = map[k]
    @Synchronized fun put(k: String, v: Any) { map[k] = v }
    @Synchronized fun clear() = map.clear()
}

/** One page of data: the last known answer first, then the fresh one. */
class Res<T : Any>(first: T?) {
    var data by mutableStateOf(first)
    var error by mutableStateOf<ApiError?>(null)
    var busy by mutableStateOf(true)
    /** True while the page shows a saved copy because the server could not be reached. */
    var saved by mutableStateOf(false)
    internal var turn by mutableIntStateOf(0)
    fun reload() { busy = true; turn++ }
}

@Suppress("UNCHECKED_CAST")
@Composable
fun <T : Any> rememberRes(path: String, ser: KSerializer<T>, tick: Any? = 0): Res<T> {
    val res = remember(path) { Res(Memo.get(path) as T?) }
    LaunchedEffect(path, tick, res.turn) {
        res.busy = true
        if (res.data == null) {
            val old = withContext(Dispatchers.IO) { Net.lastAnswer(path)?.let { t -> runCatching { AppJson.decodeFromString(ser, t) }.getOrNull() } }
            if (old != null) res.data = old
        }
        try {
            val t = Net.get(path)
            val v = withContext(Dispatchers.Default) { AppJson.decodeFromString(ser, t) }
            Memo.put(path, v); res.data = v; res.error = null; res.saved = false
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            res.error = e as? ApiError ?: ApiError("This page could not be read. Update the app or try again.", -1)
            res.saved = res.data != null && (res.error!!.status == 0 || res.error!!.status >= 500)
        }
        res.busy = false
    }
    return res
}

@Composable
inline fun <reified T : Any> rememberRes(path: String, tick: Any? = 0): Res<T> = rememberRes(path, serializer<T>(), tick)
