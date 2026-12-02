package ru.example.pitervolley.data

import kotlinx.serialization.Serializable
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

@Serializable
data class Dataset(
    val schema: Int = 1,
    val generatedAt: String = "",
    val season: String = "",
    val divisions: List<Division> = emptyList(),
    val teams: List<Team> = emptyList(),
    val players: List<Player> = emptyList(),
    val games: List<Game> = emptyList(),
    val slots: List<Slot> = emptyList(),
    /** Готовые таблицы дивизионов, снятые с сайта. */
    val standings: Map<String, List<SiteStanding>> = emptyMap(),
    /** Общая таблица Чемпионата (ключ «15-16» / «17-18»). */
    val championship: Map<String, List<SiteStanding>> = emptyMap(),
    /** Какие источники собрал ETL при публикации данных (новые файлы). */
    val sources: Sources? = null,
)

/** Какие источники удалось собрать ETL при последней публикации данных. */
@Serializable
data class Sources(
    val site: Boolean = false,
    val sheet: Boolean = false,
)

@Serializable
data class Division(
    val id: Int,
    val title: String = "",
    val competition: String = "",
    val gender: String = "",
    val birthYear: Int? = null,
    val teamLabel: Int? = null,
) {
    val genderRu: String
        get() = when (gender) {
            "boys" -> "Юноши"
            "girls" -> "Девушки"
            "men" -> "Мужчины"
            "women" -> "Женщины"
            else -> ""
        }

    /** "Юноши · 2010 г.р." or "Мужчины · 1-я команда" */
    val subtitle: String
        get() = listOfNotNull(
            genderRu.takeIf { it.isNotEmpty() },
            birthYear?.let { "$it г.р." } ?: teamLabel?.let { "$it-я команда" },
        ).joinToString(" · ")
}

@Serializable
data class Coach(
    val id: String = "",
    val name: String = "",
    val photo: String? = null,
)

@Serializable
data class Team(
    val id: String,
    val name: String = "",
    val divisionId: Int = 0,
    val logo: String? = null,
    val coaches: List<Coach> = emptyList(),
)

@Serializable
data class Player(
    val id: String,
    val name: String = "",
    val birthYear: Int? = null,
    val photo: String? = null,
    val teamId: String = "",
    val divisionId: Int = 0,
)

@Serializable
data class Game(
    val id: String,
    val divisionId: Int = 0,
    val round: Int? = null,
    var date: String? = null,
    var time: String = "",
    var venue: String = "",
    val homeId: String = "",
    val awayId: String = "",
    val home: String = "",
    val away: String = "",
    val score: String = "",
    val sets: List<List<Int>> = emptyList(),
    var slotNum: Int? = null,
    var dateSource: String? = null,
    /** Судьи из расписания федерации. */
    var refs: List<String> = emptyList(),
    /** Комментарий федерации к игре (например, кто играет первым). */
    var comment: String = "",
    /** Строка расписания выделена красным — игру правили вручную. */
    var corrected: Boolean = false,
    /** В таблице две даты для одной игры — возможен дубликат. */
    val duplicate: Boolean = false,
) {
    val hasResult: Boolean get() = score.isNotBlank()
    val homeSets: Int get() = sets.count { it.size > 1 && it[0] > it[1] }
    val awaySets: Int get() = sets.count { it.size > 1 && it[1] > it[0] }
    val localDate: LocalDate? get() = date?.let { runCatching { LocalDate.parse(it) }.getOrNull() }

    /** "08.11, сб" */
    val dateShort: String get() = formatDate(date, withYear = false)
    val dateFull: String get() = formatDate(date, withYear = true)
}

@Serializable
data class Slot(
    val num: Int? = null,
    val date: String = "",
    val time: String = "",
    val group: String = "",
    val home: String = "",
    val away: String = "",
    val venue: String = "",
    val games: Int = 1,
    val refs: List<String> = emptyList(),
    val corrected: Boolean = false,
    val ages: List<Int> = emptyList(),
    val comment: String = "",
    val gameIds: List<String>? = null,
    val divisionId: Int? = null,
    /** Год рождения дивизиона из колонки «Возраст». */
    val year: Int? = null,
    /** Номер команды Чемпионата (1-я или 2-я) для строк без возрастов. */
    val label: Int? = null,
)

@Serializable
data class SiteStanding(
    val teamId: String = "",
    val name: String = "",
    val place: Int = 0,
    val played: Int = 0,
    val wins: Int = 0,
    val losses: Int = 0,
    val points: Int = 0,
    val sets: String = "",
    val short: String = "",
)

// ------------------------------------------------------------------ date helpers

private val RU = Locale.forLanguageTag("ru-RU")
private val ISO = DateTimeFormatter.ISO_LOCAL_DATE

fun parseIsoDate(s: String?): LocalDate? =
    if (s.isNullOrBlank()) null else runCatching { LocalDate.parse(s, ISO) }.getOrNull()

fun formatDate(iso: String?, withYear: Boolean): String {
    val d = parseIsoDate(iso) ?: return "дата не назначена"
    val day = d.format(DateTimeFormatter.ofPattern("dd.MM", RU))
    val wd = d.dayOfWeek.getDisplayName(java.time.format.TextStyle.SHORT, RU)
    return if (withYear) "$day.${d.year}, $wd" else "$day, $wd"
}

fun today(): LocalDate = LocalDate.now()
