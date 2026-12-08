package ru.example.pitervolley.data

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.serialization.json.Json

/** In-memory dataset loaded once from assets/data.json. */
object Repo {

    private const val ASSET = "data.json"

    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
    }

    private var dataset: Dataset? = null

    private lateinit var divisionById: Map<Int, Division>
    private lateinit var teamById: Map<String, Team>
    private lateinit var playersByTeam: Map<String, List<Player>>
    private lateinit var playersByPerson: Map<String, List<Player>>
    private lateinit var gamesByDivision: Map<Int, List<Game>>
    private lateinit var gamesByTeam: Map<String, List<Game>>
    private val standingsCache = HashMap<Int, List<StandingRow>>()
    private val combinedCache = HashMap<Int, List<ClubRow>>()

    val isLoaded: Boolean get() = dataset != null
    val data: Dataset get() = dataset ?: error("Repo not loaded")

    /** Bumped on every dataset swap so screens can recompose. */
    val revision = MutableStateFlow(0)

    fun load(context: Context) {
        if (dataset != null) return
        val cache = Sync.cacheFile(context)
        val cached = if (cache.exists()) runCatching { cache.readText() }.getOrNull() else null
        val text = cached ?: context.assets.open(ASSET).use { it.readBytes().decodeToString() }
        apply(text)
    }

    /** Аварийная загрузка встроенных данных, если кеш не прочитался. */
    fun loadFromAssets(context: Context) {
        if (dataset != null) return
        val text = context.assets.open(ASSET).use { it.readBytes().decodeToString() }
        apply(text)
    }

    /** Swap in a newly downloaded dataset (called from [Sync]). */
    fun apply(text: String) {
        apply(json.decodeFromString<Dataset>(text), hideUndatedTeams = true)
    }

    /** Swap in an already parsed dataset (called from [SiteSync]). */
    fun apply(ds: Dataset, hideUndatedTeams: Boolean = false) {
        // адреса залов приводим к единому виду, чтобы не было «дублей» одного зала
        val normalized = ds.copy(
            games = ds.games.map { it.copy(venue = VenueNormalizer.normalize(it.venue)) },
            slots = ds.slots.map { it.copy(venue = VenueNormalizer.normalize(it.venue)) },
        )
        // Скрываем команды без датированных игр (снятые с турнира), как в ETL.
        val datedTeamIds = normalized.games
            .filter { !it.date.isNullOrBlank() }
            .flatMap { listOf(it.homeId, it.awayId) }
            .toSet()
        val hiddenTeamIds = if (hideUndatedTeams) {
            normalized.teams.filter { it.id !in datedTeamIds }.map { it.id }.toSet()
        } else {
            emptySet()
        }
        val clean = if (hiddenTeamIds.isEmpty()) {
            normalized
        } else {
            normalized.copy(
                teams = normalized.teams.filter { it.id !in hiddenTeamIds },
                games = normalized.games.filter { it.homeId !in hiddenTeamIds && it.awayId !in hiddenTeamIds },
                players = normalized.players.filter { it.teamId !in hiddenTeamIds },
            )
        }
        dataset = clean
        TeamLinks.prune(clean.players)

        divisionById = clean.divisions.associateBy { it.id }
        teamById = clean.teams.associateBy { it.id }
        playersByTeam = clean.players.groupBy { it.teamId }
        playersByPerson = clean.players.groupBy { effectivePersonKey(it) }
        gamesByDivision = clean.games.groupBy { it.divisionId }
        gamesByTeam = HashMap<String, MutableList<Game>>().apply {
            for (g in clean.games) {
                getOrPut(g.homeId) { mutableListOf() }.add(g)
                getOrPut(g.awayId) { mutableListOf() }.add(g)
            }
        }
        standingsCache.clear()
        combinedCache.clear()
        revision.value = revision.value + 1
    }

    // ---------------------------------------------------------------- lookups

    fun division(id: Int): Division? = divisionById[id]
    fun team(id: String): Team? = teamById[id]
    fun teamsOf(divisionId: Int): List<Team> = data.teams.filter { it.divisionId == divisionId }.sortedBy { it.name }
    fun playersOf(teamId: String): List<Player> {
        val base = playersByTeam[teamId].orEmpty()
        val extra = TeamLinks.playersOf(teamId).mapNotNull { id -> data.players.firstOrNull { it.id == id } }
        if (extra.isEmpty()) return base
        return (base + extra.filter { linked -> base.none { it.id == linked.id } })
    }

    fun gamesOf(divisionId: Int): List<Game> =
        gamesByDivision[divisionId].orEmpty().sortedWith(compareBy({ it.localDate == null }, { it.localDate }, { it.time }))

    fun gamesOfTeam(teamId: String): List<Game> =
        gamesByTeam[teamId].orEmpty().sortedWith(compareBy({ it.localDate == null }, { it.localDate }, { it.time }))

    fun game(id: String): Game? = data.games.firstOrNull { it.id == id }

    fun game(divisionId: Int, id: String): Game? =
        gamesByDivision[divisionId]?.firstOrNull { it.id == id } ?: data.games.firstOrNull { it.id == id }

    // ---------------------------------------------------------------- players as persons

    /**
     * Один человек может быть заявлен за несколько команд (разные дивизионы/возрасты).
     * Ключ человека — нормализованное ФИО + год рождения. Регистр не важен,
     * «е»/«ё» и «и»/«й» считаются одной буквой.
     */
    fun personKey(name: String, birthYear: Int?): String {
        val tokens = name.lowercase()
            .replace('ё', 'е')
            .replace('й', 'и')
            .replace(".", " ")
            .split(Regex("\\s+"))
            .filter { it.isNotBlank() }
            .sorted()
            .joinToString(" ")
        return "$tokens|${birthYear ?: 0}"
    }

    fun personKeyOf(player: Player): String = effectivePersonKey(player)

    /** Ключ с учётом ручных правок: разделение записей и склейка разных написаний. */
    fun effectivePersonKey(player: Player): String {
        if (PersonOverrides.isSplit(player.id)) return "id:${player.id}"
        return PersonOverrides.resolve(personKey(player.name, player.birthYear))
    }

    fun rebuildPersons() {
        if (!isLoaded) return
        playersByPerson = data.players.groupBy { effectivePersonKey(it) }
        revision.value = revision.value + 1
    }

    /** Сколько уникальных людей (а не записей в командах). */
    fun personCount(): Int = if (isLoaded) playersByPerson.size else 0

    /**
     * Приводит сохранённое значение к ключу человека. Поддерживает старые записи,
     * где хранился id игрока.
     */
    fun resolvePersonKey(token: String): String {
        data.players.firstOrNull { it.id == token }?.let { return effectivePersonKey(it) }
        return if (token.startsWith("id:")) token else PersonOverrides.resolve(token)
    }

    fun playersOfPerson(key: String): List<Player> = playersByPerson[key].orEmpty()

    /**
     * Все тренеры из данных сайта: один человек — все его команды.
     * Объединяем по фамилии и имени, как игроков: отчество и разный id не мешают.
     */
    /** Судья и его игры из листа назначений. */
    data class RefereeEntry(val key: String, val name: String, val games: List<Game>)

    fun refereeNameKey(name: String): String =
        name.lowercase()
            .replace('ё', 'е')
            .replace('й', 'и')
            .split(Regex("\\\\s+"))
            .filter { it.isNotBlank() }
            .joinToString(" ")

    fun referees(): List<RefereeEntry> {
        if (!isLoaded) return emptyList()
        val games = LinkedHashMap<String, MutableList<Game>>()
        val names = LinkedHashMap<String, String>()
        for (game in data.games) {
            for (ref in game.refs) {
                val name = ref.trim()
                if (name.isEmpty()) continue
                val key = refereeNameKey(name)
                if (key.isEmpty()) continue
                names.getOrPut(key) { name }
                val list = games.getOrPut(key) { mutableListOf() }
                if (list.none { it.divisionId == game.divisionId && it.id == game.id }) list.add(game)
            }
        }
        return names.map { (key, name) -> RefereeEntry(key, name, games[key].orEmpty()) }
            .sortedBy { it.name.lowercase() }
    }

    fun referee(key: String): RefereeEntry? = referees().firstOrNull { it.key == key }

    fun coaches(): List<CoachEntry> {
        if (!isLoaded) return emptyList()
        val groups = LinkedHashMap<String, MutableList<Coach>>()
        val teams = LinkedHashMap<String, MutableList<Team>>()
        for (team in data.teams) {
            for (coach in team.coaches) {
                val key = coachNameKey(coach.name)
                groups.getOrPut(key) { mutableListOf() }.add(coach)
                teams.getOrPut(key) { mutableListOf() }.add(team)
            }
        }
        val entries = groups.map { (key, list) ->
            val best = list.maxByOrNull { it.name.trim().split(" ").size } ?: list.first()
            val display = COACH_DISPLAY[coachNameKey(best.name)]
            val shown = if (display != null) best.copy(name = display) else best
            CoachEntry(shown, teams[key].orEmpty().distinctBy { it.id })
        }
        // «Иванов Иван» без отчества сливаем с единственным вариантом «Иванов Иван Иванович»
        val shortKey = { name: String ->
            name.lowercase().replace('ё', 'е').trim()
                .split(" ").filter { it.isNotBlank() }.take(2).joinToString(" ")
        }
        val result = mutableListOf<CoachEntry>()
        for (group in entries.groupBy { shortKey(it.coach.name) }.values) {
            val full = group.filter { it.coach.name.trim().split(" ").size >= 3 }
            val partial = group.filter { it.coach.name.trim().split(" ").size < 3 }
            if (full.size == 1 && partial.isNotEmpty()) {
                val target = full[0]
                val allTeams = (target.teams + partial.flatMap { it.teams }).distinctBy { it.id }
                result.add(CoachEntry(target.coach, allTeams))
            } else {
                result.addAll(group)
            }
        }
        return result.sortedBy { it.coach.name }
    }

    /** Ключ тренера: первые два слова ФИО (фамилия и имя), без отчества. */
    /** Ручные объединения: разные написания одного тренера -> один ключ. */
    private val COACH_ALIASES = mapOf(
        "шкорин алексей петрович" to "шкорин алексей павлович",
    )
    private val COACH_DISPLAY = mapOf(
        "шкорин алексей павлович" to "Шкорин Алексей Павлович",
    )

    fun coachDisplayName(name: String): String = COACH_DISPLAY[coachNameKey(name)] ?: name

    fun coachNameKey(name: String): String {
        val full = name.lowercase().replace('ё', 'е').trim()
            .split(" ").filter { it.isNotBlank() }.joinToString(" ")
        return COACH_ALIASES[full] ?: full
    }

    fun teamsOfPerson(key: String): List<Team> {
        val base = playersOfPerson(key).mapNotNull { team(it.teamId) }
        val linked = playersOfPerson(key)
            .flatMap { player -> TeamLinks.teamsOf(player.id).mapNotNull { team(it) } }
        return (base + linked).distinctBy { it.id }
    }

    fun person(key: String): Person? {
        val players = playersOfPerson(key)
        if (players.isEmpty()) return null
        val first = players.first()
        return Person(key, first.name, first.birthYear, players, teamsOfPerson(key))
    }

    fun baseKeyOf(player: Player): String = personKey(player.name, player.birthYear)

    /** Есть ли у человека ручные правки группировки (разделение или объединение). */
    fun hasManualEdits(personKey: String, baseKey: String): Boolean {
        if (!isLoaded) return false
        if (personKey.startsWith("id:") || personKey != baseKey) return true
        val ids = data.players.filter { baseKeyOf(it) == baseKey }.map { it.id }
        return ids.any { PersonOverrides.isSplit(it) }
    }

    /** Сбрасывает ручные правки всех записей с этим базовым ключом. */
    fun resetManualEdits(baseKey: String) {
        if (!isLoaded) return
        val ids = data.players.filter { baseKeyOf(it) == baseKey }.map { it.id }
        PersonOverrides.resetFor(baseKey, ids)
        rebuildPersons()
    }

    fun divisionsByCompetition(): Map<String, List<Division>> =
        data.divisions.groupBy { it.competition }.toSortedMap()

    // ---------------------------------------------------------------- feeds

    private fun startOf(game: Game): java.time.LocalDateTime? {
        val date = game.localDate ?: return null
        val time = runCatching { java.time.LocalTime.parse(game.time.padStart(5, '0')) }
            .getOrElse { java.time.LocalTime.MIDNIGHT }
        return java.time.LocalDateTime.of(date, time)
    }

    /** Игра считается прошедшей, если с её начала прошёл час. */
    fun isPastGame(game: Game): Boolean {
        val start = startOf(game) ?: return false
        return start.plusHours(1).isBefore(java.time.LocalDateTime.now())
    }

    /** Ближайшие игры: ещё не начавшиеся или начавшиеся меньше часа назад; без даты — в конце. */
    fun upcoming(limit: Int): List<Game> =
        data.games
            .filter { !isPastGame(it) }
            .sortedWith(compareBy({ it.localDate == null }, { it.localDate }, { it.time }))
            .take(limit)

    /** Прошедшие игры, свежие сверху. */
    fun past(limit: Int): List<Game> =
        data.games
            .filter { isPastGame(it) }
            .sortedWith(compareByDescending<Game> { it.localDate }.thenByDescending { it.time })
            .take(limit)

    /** All dated games, newest dates first (for the calendar list). */
    fun calendarGames(): List<Game> =
        data.games.filter { it.localDate != null }
            .sortedWith(compareByDescending<Game> { it.localDate }.thenBy { it.time })

    fun gamesOn(date: String): List<Game> = data.games.filter { it.date == date }.sortedBy { it.time }

    // ---------------------------------------------------------------- standings

    /** Общая таблица Чемпионата с сайта: одна строка на клуб. */
    fun championshipStandings(divisionId: Int): List<StandingRow>? {
        val division = divisionById[divisionId] ?: return null
        if (division.birthYear != null || division.teamLabel == null) return null
        val pair = data.divisions
            .filter {
                it.competition == division.competition && it.gender == division.gender &&
                    it.birthYear == null
            }
            .map { it.id }
            .sorted()
            .joinToString("-")
        val rows = data.championship[pair] ?: return null
        if (rows.isEmpty()) return null
        val pairDivisions = data.divisions.filter { it.id in pair.split("-").mapNotNull { it.toIntOrNull() } }.map { it.id }.toSet()
        val pairTeams = data.teams.filter { it.divisionId in pairDivisions }
        val result = rows.mapNotNull { row ->
            val team = pairTeams.firstOrNull { it.name == row.name } ?: return@mapNotNull null
            StandingRow(team).apply {
                note = ""
                played = row.played
                wins = row.wins
                losses = row.losses
                points = row.points
                val parts = row.sets.split(":")
                if (parts.size == 2) {
                    setsFor = parts[0].trim().toIntOrNull() ?: 0
                    setsAgainst = parts[1].trim().toIntOrNull() ?: 0
                }
            }
        }
        return result.ifEmpty { null }
    }

    /** Таблица, снятая с сайта (готовая, не считаем сами). */
    fun siteStandings(divisionId: Int): List<StandingRow>? {
        val rows = data.standings[divisionId.toString()] ?: return null
        if (rows.isEmpty()) return null
        val divisionTeams = data.teams.filter { it.divisionId == divisionId }
        val result = rows.mapNotNull { row ->
            val team = divisionTeams.firstOrNull { row.teamId.isNotBlank() && it.id == row.teamId }
                ?: divisionTeams.firstOrNull { it.name == row.name }
                ?: return@mapNotNull null
            StandingRow(team).apply {
                played = row.played
                wins = row.wins
                losses = row.losses
                points = row.points
                val parts = row.sets.split(":")
                if (parts.size == 2) {
                    setsFor = parts[0].trim().toIntOrNull() ?: 0
                    setsAgainst = parts[1].trim().toIntOrNull() ?: 0
                }
            }
        }
        return result.ifEmpty { null }
    }

    fun standings(divisionId: Int): List<StandingRow> = standingsCache.getOrPut(divisionId) {
        val division = divisionById[divisionId]
        val firstTeam = division?.teamLabel == 1
        val championship = isChampionship(division)
        val young2015 = division?.birthYear == 2015
        val rows = LinkedHashMap<String, StandingRow>()
        for (team in teamsOf(divisionId)) {
            rows[team.id] = StandingRow(team)
        }
        // Юноши 2009: ГОШИОР и Зенит-УОР играют вне конкурса.
        val outOfCompetition = LinkedHashSet<String>()
        val outMarkers = mapOf(
            "boys-2009" to listOf("гошиор", "сборная"),
            "girls-2009" to listOf("коренькова"),
            "girls-2011" to listOf("корабелка"),
        )
        val markers = outMarkers["${division?.gender}-${division?.birthYear}"].orEmpty()
        if (markers.isNotEmpty()) {
            for (team in teamsOf(divisionId)) {
                val name = team.name.lowercase()
                if (markers.any { name.contains(it) }) outOfCompetition.add(team.id)
            }
        }
        for (row in rows.values) {
            if (row.team.id in outOfCompetition) row.outOfCompetition = true
        }
        for (g in gamesOf(divisionId)) {
            if (!g.hasResult || g.sets.isEmpty()) continue
            val home = rows.getOrPut(g.homeId) { StandingRow(teamById[g.homeId] ?: Team(g.homeId, g.home, divisionId)) }
            val away = rows.getOrPut(g.awayId) { StandingRow(teamById[g.awayId] ?: Team(g.awayId, g.away, divisionId)) }
            val homeOut = g.homeId in outOfCompetition
            val awayOut = g.awayId in outOfCompetition
            val countHome = homeOut || !awayOut
            val countAway = awayOut || !homeOut
            val hs = g.homeSets
            val asets = g.awaySets
            if (countHome) {
                home.played++
                home.setsFor += hs
                home.setsAgainst += asets
            }
            if (countAway) {
                away.played++
                away.setsFor += asets
                away.setsAgainst += hs
            }
            for (set in g.sets) {
                if (set.size < 2) continue
                if (countHome) {
                    home.ballsFor += set[0]
                    home.ballsAgainst += set[1]
                }
                if (countAway) {
                    away.ballsFor += set[1]
                    away.ballsAgainst += set[0]
                }
            }
            if (young2015) {
                if (countHome) awardYoungPoints(home, hs, asets)
                if (countAway) awardYoungPoints(away, asets, hs)
            } else if (championship) {
                if (countHome) awardChampionshipPoints(home, hs, asets, firstTeam)
                if (countAway) awardChampionshipPoints(away, asets, hs, firstTeam)
            } else {
                if (countHome) awardPremierPoints(home, hs, asets)
                if (countAway) awardPremierPoints(away, asets, hs)
            }
        }
        val ranked = rows.values.sortedWith(RANK_ORDER)
        val headToHeadGames = gamesOf(divisionId).filter { g ->
            !((g.homeId in outOfCompetition) xor (g.awayId in outOfCompetition))
        }
        orderWithHeadToHead(ranked, headToHeadGames, division)
    }

    fun isChampionship(division: Division?): Boolean =
        division?.competition?.contains("Чемпионат", ignoreCase = true) == true

    /** Очки Первенства: 3 за 3:0–3:1, 2 за 3:2, 1 за поражение 2:3. */
    /** Юноши и девушки 2015 г.р.: матчи до двух побед, очки 3/2/1/0. */
    private fun awardYoungPoints(row: StandingRow, won: Int, lost: Int) {
        if (won > lost) {
            row.wins++
            row.points += if (lost == 0) 3 else 2
        } else if (lost > won) {
            row.losses++
            if (won == 1 && lost == 2) row.points += 1
        }
    }

    private fun awardPremierPoints(row: StandingRow, won: Int, lost: Int) {
        when {
            won > lost -> {
                row.wins++
                row.points += if (won == 3 && lost == 2) 2 else 3
            }
            lost > won -> {
                row.losses++
                if (won == 2 && lost == 3) row.points += 1
            }
        }
    }

    /**
     * Очки Чемпионата (п. 6.3.1): у первой команды 6/4/2/0, у второй — 3/2/1/0.
     */
    private fun awardChampionshipPoints(row: StandingRow, won: Int, lost: Int, firstTeam: Boolean) {
        val win = won > lost
        if (win) row.wins++ else if (lost > won) row.losses++
        row.points += when {
            win && won == 3 && lost == 2 -> if (firstTeam) 4 else 2
            win -> if (firstTeam) 6 else 3
            !win && won == 2 && lost == 3 -> if (firstTeam) 2 else 1
            else -> 0
        }
    }

    /**
     * Порядок мест по п. 6.5.2 Первенства СПб: победы → очки → партии → мячи,
     * при полном равенстве — личные встречи.
     */
    private val RANK_ORDER = Comparator<StandingRow> { a, b ->
        var c = b.wins.compareTo(a.wins)
        if (c != 0) return@Comparator c
        c = b.points.compareTo(a.points)
        if (c != 0) return@Comparator c
        c = ratioCompare(a.setsFor, a.setsAgainst, b.setsFor, b.setsAgainst)
        if (c != 0) return@Comparator -c
        c = ratioCompare(a.ballsFor, a.ballsAgainst, b.ballsFor, b.ballsAgainst)
        if (c != 0) return@Comparator -c
        0
    }

    private fun orderWithHeadToHead(ranked: List<StandingRow>, games: List<Game>, division: Division?): List<StandingRow> {
        val result = ArrayList<StandingRow>(ranked.size)
        var i = 0
        while (i < ranked.size) {
            var j = i + 1
            while (j < ranked.size && RANK_ORDER.compare(ranked[i], ranked[j]) == 0) j++
            val group = ranked.subList(i, j)
            if (group.size == 1) result += group[0] else result += sortByHeadToHead(group, games, division)
            i = j
        }
        return result
    }

    /** Очки, набранные командами в матчах только между собой. */
    private fun sortByHeadToHead(group: List<StandingRow>, games: List<Game>, division: Division?): List<StandingRow> {
        val ids = group.map { it.team.id }.toSet()
        val mini = HashMap<String, Int>()
        for (g in games) {
            if (!g.hasResult || g.sets.isEmpty()) continue
            if (g.homeId !in ids || g.awayId !in ids) continue
            val hs = g.homeSets
            val asets = g.awaySets
            val firstTeam = division?.teamLabel == 1
            val championship = isChampionship(division)
            val young2015 = division?.birthYear == 2015
            fun points(won: Int, lost: Int): Pair<Int, Int> = when {
                young2015 -> if (won > lost) (if (lost == 0) 3 else 2) to 0
                    else if (won == 1 && lost == 2) 0 to 1 else 0 to 0
                championship -> when {
                    won > lost -> (if (won == 3 && lost == 2) (if (firstTeam) 4 else 2) else (if (firstTeam) 6 else 3)) to 0
                    won == 2 && lost == 3 -> 0 to (if (firstTeam) 2 else 1)
                    else -> 0 to 0
                }
                won > lost -> (if (won == 3 && lost == 2) 2 else 3) to 0
                won == 2 && lost == 3 -> 0 to 1
                else -> 0 to 0
            }
            if (hs > asets) {
                val (wp, lp) = points(hs, asets)
                mini[g.homeId] = (mini[g.homeId] ?: 0) + wp
                mini[g.awayId] = (mini[g.awayId] ?: 0) + lp
            } else if (asets > hs) {
                val (wp, lp) = points(asets, hs)
                mini[g.awayId] = (mini[g.awayId] ?: 0) + wp
                mini[g.homeId] = (mini[g.homeId] ?: 0) + lp
            }
        }
        return group.sortedWith(
            compareByDescending<StandingRow> { mini[it.team.id] ?: 0 }
                .thenByDescending { it.wins }
                .thenBy { it.team.name },
        )
    }

    private fun clubKey(name: String): String =
        name.lowercase().replace('ё', 'е').replace(Regex("\\s+"), " ").trim()

    /**
     * Общая таблица Чемпионата (п. 6.3): первая и вторая команды коллектива
     * складываются в одну строку.
     */
    fun combinedStandings(divisionId: Int): List<ClubRow> = combinedCache.getOrPut(divisionId) {
        val division = divisionById[divisionId] ?: return@getOrPut emptyList()
        val pairIds = data.divisions
            .filter { it.competition == division.competition && it.gender == division.gender && it.birthYear == null }
            .map { it.id }
            .toSet()
        if (pairIds.isEmpty()) return@getOrPut emptyList()

        val clubs = LinkedHashMap<String, ClubRow>()
        for (team in data.teams.filter { it.divisionId in pairIds }) {
            val row = clubs.getOrPut(clubKey(team.name)) { ClubRow(team.name) }
            row.teams += team
        }

        val games = data.games.filter { it.divisionId in pairIds && it.hasResult && it.sets.isNotEmpty() }
        for (g in games) {
            val home = clubs[clubKey(teamById[g.homeId]?.name ?: g.home)] ?: continue
            val away = clubs[clubKey(teamById[g.awayId]?.name ?: g.away)] ?: continue
            val firstTeam = divisionById[g.divisionId]?.teamLabel == 1
            val hs = g.homeSets
            val asets = g.awaySets

            home.played++
            away.played++
            home.setsFor += hs
            home.setsAgainst += asets
            away.setsFor += asets
            away.setsAgainst += hs
            for (set in g.sets) {
                if (set.size < 2) continue
                home.ballsFor += set[0]
                home.ballsAgainst += set[1]
                away.ballsFor += set[1]
                away.ballsAgainst += set[0]
            }
            addClubPoints(home, hs, asets, firstTeam)
            addClubPoints(away, asets, hs, firstTeam)
        }

        val ranked = clubs.values.sortedWith(CLUB_ORDER)
        orderClubsWithHeadToHead(ranked, games)
    }

    private fun addClubPoints(row: ClubRow, won: Int, lost: Int, firstTeam: Boolean) {
        val win = won > lost
        if (win) row.wins++ else if (lost > won) row.losses++
        row.points += when {
            win && won == 3 && lost == 2 -> if (firstTeam) 4 else 2
            win -> if (firstTeam) 6 else 3
            !win && won == 2 && lost == 3 -> if (firstTeam) 2 else 1
            else -> 0
        }
    }

    private val CLUB_ORDER = Comparator<ClubRow> { a, b ->
        var c = b.wins.compareTo(a.wins)
        if (c != 0) return@Comparator c
        c = b.points.compareTo(a.points)
        if (c != 0) return@Comparator c
        c = ratioCompare(a.setsFor, a.setsAgainst, b.setsFor, b.setsAgainst)
        if (c != 0) return@Comparator -c
        c = ratioCompare(a.ballsFor, a.ballsAgainst, b.ballsFor, b.ballsAgainst)
        if (c != 0) return@Comparator -c
        0
    }

    private fun orderClubsWithHeadToHead(ranked: List<ClubRow>, games: List<Game>): List<ClubRow> {
        val result = ArrayList<ClubRow>(ranked.size)
        var i = 0
        while (i < ranked.size) {
            var j = i + 1
            while (j < ranked.size && ranked[i].wins == ranked[j].wins && ranked[i].points == ranked[j].points) j++
            val group = ranked.subList(i, j)
            result += if (group.size == 1) group else sortClubsByHeadToHead(group, games)
            i = j
        }
        return result
    }

    /** Личные встречи коллективов: сначала победы, затем очки в матчах между ними. */
    private fun sortClubsByHeadToHead(group: List<ClubRow>, games: List<Game>): List<ClubRow> {
        val names = group.map { it.name }.toSet()
        val hWins = HashMap<String, Int>()
        val hPoints = HashMap<String, Int>()
        for (g in games) {
            val homeKey = clubKey(teamById[g.homeId]?.name ?: g.home)
            val awayKey = clubKey(teamById[g.awayId]?.name ?: g.away)
            if (homeKey !in names || awayKey !in names) continue
            val firstTeam = divisionById[g.divisionId]?.teamLabel == 1
            val hs = g.homeSets
            val asets = g.awaySets
            val homeWon = hs > asets
            val winnerKey = if (homeWon) homeKey else awayKey
            val loserKey = if (homeWon) awayKey else homeKey
            val winnerSets = if (homeWon) hs else asets
            val loserSets = if (homeWon) asets else hs
            hWins[winnerKey] = (hWins[winnerKey] ?: 0) + 1
            val winnerPoints = when {
                winnerSets == 3 && loserSets == 2 -> if (firstTeam) 4 else 2
                else -> if (firstTeam) 6 else 3
            }
            val loserPoints = if (winnerSets == 3 && loserSets == 2) (if (firstTeam) 2 else 1) else 0
            hPoints[winnerKey] = (hPoints[winnerKey] ?: 0) + winnerPoints
            hPoints[loserKey] = (hPoints[loserKey] ?: 0) + loserPoints
        }
        return group.sortedWith(
            compareByDescending<ClubRow> { hWins[it.name] ?: 0 }
                .thenByDescending { hPoints[it.name] ?: 0 }
                .thenByDescending { it.setsRatio }
                .thenByDescending { it.ballsRatio }
                .thenBy { it.name },
        )
    }

    /** Сравнение дробей без потери точности; x/0 при x > 0 — бесконечность, 0/0 — ноль. */
    private fun ratioCompare(aNum: Int, aDen: Int, bNum: Int, bDen: Int): Int {
        // 0:0 (игр не было) считаем как 0, а не как «ничья» с любым отношением
        val aEmpty = aNum == 0 && aDen == 0
        val bEmpty = bNum == 0 && bDen == 0
        if (aEmpty && bEmpty) return 0
        if (aEmpty) return if (bNum == 0) 0 else -1
        if (bEmpty) return if (aNum == 0) 0 else 1

        val aInf = aDen == 0 && aNum > 0
        val bInf = bDen == 0 && bNum > 0
        if (aInf || bInf) return when {
            aInf && bInf -> 0
            aInf -> 1
            else -> -1
        }
        val left = aNum.toLong() * bDen
        val right = bNum.toLong() * aDen
        return left.compareTo(right)
    }
}

data class CoachEntry(val coach: Coach, val teams: List<Team>)

data class StandingRow(val team: Team) {
    var outOfCompetition: Boolean = false
    var note: String = ""
    var played: Int = 0
    var wins: Int = 0
    var losses: Int = 0
    var points: Int = 0
    var setsFor: Int = 0
    var setsAgainst: Int = 0
    var ballsFor: Int = 0
    var ballsAgainst: Int = 0

    val setsRatio: Double get() = if (setsAgainst == 0) setsFor.toDouble() else setsFor.toDouble() / setsAgainst
    val ballsRatio: Double get() = if (ballsAgainst == 0) ballsFor.toDouble() else ballsFor.toDouble() / ballsAgainst
    val setsText: String get() = "$setsFor:$setsAgainst"
    val ballsText: String get() = "$ballsFor:$ballsAgainst"
}

/** Коллектив Чемпионата: первая и вторая команды в одной строке общей таблицы. */
data class ClubRow(val name: String) {
    val teams = mutableListOf<Team>()
    var played: Int = 0
    var wins: Int = 0
    var losses: Int = 0
    var points: Int = 0
    var setsFor: Int = 0
    var setsAgainst: Int = 0
    var ballsFor: Int = 0
    var ballsAgainst: Int = 0

    val setsRatio: Double get() = if (setsAgainst == 0) setsFor.toDouble() else setsFor.toDouble() / setsAgainst
    val ballsRatio: Double get() = if (ballsAgainst == 0) ballsFor.toDouble() else ballsFor.toDouble() / ballsAgainst
    val setsText: String get() = "$setsFor:$setsAgainst"
    val ballsText: String get() = "$ballsFor:$ballsAgainst"
}

/** Один человек: может быть заявлен за несколько команд разных дивизионов. */
data class Person(    val key: String,
    val name: String,
    val birthYear: Int?,
    val players: List<Player>,
    val teams: List<Team>,
) {
    val teamNames: String get() = teams.joinToString(", ") { it.name }

    /** У одного человека в разных командах могут быть разные фото — берём первое доступное. */
    val photo: String? get() = players.firstNotNullOfOrNull { it.photo }
}
