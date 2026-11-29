package ru.example.pitervolley.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import ru.example.pitervolley.data.PersonOverrides
import ru.example.pitervolley.data.ReminderSettings
import ru.example.pitervolley.data.Repo
import ru.example.pitervolley.data.SiteSync
import ru.example.pitervolley.notify.ReminderWorker
import ru.example.pitervolley.ui.ScreenScaffold
import ru.example.pitervolley.ui.SectionTitle

@Composable
fun SettingsScreen(onBack: () -> Unit, onOpenHelp: () -> Unit = {}, onOpenNotice: () -> Unit = {}) {
    var version by remember { mutableIntStateOf(0) }
    val context = LocalContext.current
    val reminders by ReminderSettings.state.collectAsState()
    val splitCount = remember(version) { PersonOverrides.splitCount() }
    val mergeCount = remember(version) { PersonOverrides.mergeCount() }
    val linksCount = remember(version) { ru.example.pitervolley.data.TeamLinks.count() }
    val persons = remember(version) { Repo.personCount() }
    val favTeams by ru.example.pitervolley.data.Favorites.teams.collectAsState()
    val favPersons by ru.example.pitervolley.data.Favorites.persons.collectAsState()

    ScreenScaffold(title = "Настройки", onBack = onBack) { padding ->
        Column(
            Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState()),
        ) {

            // ---------------------------------------------------------- о проекте
            SectionTitle("О проекте")
            Card(
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp),
            ) {
                Column(Modifier.padding(16.dp)) {
                    Text(
                        "Нравится приложение?",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold,
                    )
                    Spacer(Modifier.height(2.dp))
                    Text(
                        "Помоги развитию — поддержи проект.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(8.dp))
                    androidx.compose.material3.FilledTonalButton(
                        onClick = {
                            runCatching {
                                context.startActivity(
                                    android.content.Intent(
                                        android.content.Intent.ACTION_VIEW,
                                        android.net.Uri.parse("https://spasibomir.ru/pay/35620"),
                                    ),
                                )
                            }
                        },
                    ) {
                        Text("Поддержать проект")
                    }
                    Spacer(Modifier.height(14.dp))
                    Text(
                        "VolleyPiter — некоммерческий проект, сделанный в помощь болельщикам и тренерам.",
                        style = MaterialTheme.typography.bodySmall,
                    )
                    Spacer(Modifier.height(8.dp))
                    val linkStyle = TextLinkStyles(
                        style = SpanStyle(
                            color = MaterialTheme.colorScheme.primary,
                            fontWeight = FontWeight.SemiBold,
                            textDecoration = TextDecoration.Underline,
                        ),
                    )
                    Text(
                        buildAnnotatedString {
                            append("Приложение не является официальным продуктом федерации. Данные собраны из открытых источников: ")
                            withLink(LinkAnnotation.Url("https://pitervolley.ru", linkStyle)) {
                                append("pitervolley.ru")
                            }
                            append(" и ")
                            withLink(
                                LinkAnnotation.Url(
                                    "https://docs.google.com/spreadsheets/d/1qVhAPMFcWAFylnoy2529uQzTXeBs6lOvfvpWbH2x6u4/edit",
                                    linkStyle,
                                ),
                            ) {
                                append("таблицы расписания")
                            }
                            append(".")
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(12.dp))
                    Text(
                        "Для удаления контента напишите:",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(2.dp))
                    Text(
                        text = "evsujkov@yandex.ru",
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.clickable {
                            runCatching {
                                context.startActivity(
                                    android.content.Intent(
                                        android.content.Intent.ACTION_SENDTO,
                                        android.net.Uri.parse("mailto:evsujkov@yandex.ru"),
                                    ),
                                )
                            }
                        },
                    )
                }
            }
            // ---------------------------------------------------------- помощь
            SectionTitle("Справка")
            Card(
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp)
                    .clickable { onOpenHelp() },
            ) {
                Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            "Как пользоваться",
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold,
                        )
                        Spacer(Modifier.height(2.dp))
                        Text(
                            "Избранное, календарь, правки игроков, напоминания — коротко",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Text("›", style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.primary)
                }
            }

            // ---------------------------------------------------------- напоминания
            SectionTitle("Напоминания")
            Card(
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp),
            ) {
                Column(Modifier.padding(16.dp)) {
                    Text(
                        "Напоминание приходит в 18:00 за день до игры. Можно включить несколько источников сразу.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(8.dp))

                    ReminderSwitch(
                        title = "Все игры",
                        subtitle = "Напоминать о любой игре расписания",
                        checked = reminders.allGames,
                    ) {
                        ReminderSettings.setAllGames(it)
                        ReminderWorker.sync(context)
                    }

                    ReminderSwitch(
                        title = "Избранные команды",
                        subtitle = "Команды, отмеченные звёздочкой",
                        checked = reminders.favoriteTeams,
                    ) {
                        ReminderSettings.setFavoriteTeams(it)
                        ReminderWorker.sync(context)
                    }

                    ReminderSwitch(
                        title = "Избранные игроки",
                        subtitle = "Команды ваших избранных игроков",
                        checked = reminders.favoritePlayers,
                    ) {
                        ReminderSettings.setFavoritePlayers(it)
                        ReminderWorker.sync(context)
                    }

                    ReminderSwitch(
                        title = "Выбранные дивизионы",
                        subtitle = "Отдельные возрасты и команды",
                        checked = reminders.divisionsOn,
                    ) {
                        ReminderSettings.setDivisionsOn(it)
                        ReminderWorker.sync(context)
                    }

                    if (reminders.divisionsOn) {
                        DivisionPicker(
                            selected = reminders.divisionIds,
                            onToggle = {
                                ReminderSettings.toggleDivision(it)
                                ReminderWorker.sync(context)
                            },
                        )
                    }

                    Spacer(Modifier.height(8.dp))
                    androidx.compose.material3.FilledTonalButton(
                        onClick = {
                            ReminderSettings.disableAll()
                            ReminderWorker.sync(context)
                        },
                        enabled = reminders.anyEnabled,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text("Без напоминаний")
                    }
                }
            }

            if (!reminders.anyEnabled) {
                Text(
                    "Напоминания отключены — приложение не будет присылать уведомления об играх.",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
                )
            }

            // ---------------------------------------------------------- данные
            SectionTitle("Объявление для веба")
            Card(
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp)
                    .clickable { onOpenNotice() },
            ) {
                Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            "Объявление для веба",
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold,
                        )
                        Spacer(Modifier.height(2.dp))
                        Text(
                            "Опубликовать сообщение, которое увидят при первом запуске",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Text("›", style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.primary)
                }
            }

            SectionTitle("Данные")
            Card(
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp),
            ) {
                Column(Modifier.padding(16.dp)) {
                    Text("Источник", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(4.dp))
                    Text(
                        SiteSync.lastSourceText(context) ?: "нет данных",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(12.dp))
                    Text("Данные на", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(4.dp))
                    Text(
                        ru.example.pitervolley.data.TimeText.dataStamp(Repo.data.generatedAt) ?: "нет данных",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(12.dp))
                    Text("Проверка", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(4.dp))
                    Text(
                        SiteSync.lastSyncText(context),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(12.dp))
                    Text("В базе", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(4.dp))
                    Text(
                        buildString {
                            append(ru.example.pitervolley.data.countPlayers(persons))
                            append(" · ")
                            append("${Repo.data.games.size} игр")
                            append(" · ")
                            append("${Repo.data.teams.size} команд")
                            append(" · ")
                            append("${Repo.data.divisions.size} дивизионов")
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(12.dp))
                    Text("Избранное", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(4.dp))
                    Text(
                        "${favTeams.size} ${if (favTeams.size == 1) "команда" else "команд"} · " +
                            "${favPersons.size} ${if (favPersons.size == 1) "игрок" else "игроков"}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            // ---------------------------------------------------------- группировка
            SectionTitle("Ручная группировка игроков")
            Card(
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp),
            ) {
                Column(Modifier.padding(16.dp)) {
                    Text(
                        "Правки на карточке игрока: «Это разные люди» и «Связать с игроком». " +
                            "Сейчас правок: " +
                            ru.example.pitervolley.data.countSplits(splitCount) + ", " +
                            ru.example.pitervolley.data.countMerges(mergeCount) + ", " +
                            "привязок к командам: $linksCount.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(12.dp))
                    Text(
                        text = "Сейчас правок: ${ru.example.pitervolley.data.countSplits(splitCount)}, " +
                            ru.example.pitervolley.data.countMerges(mergeCount),
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Spacer(Modifier.height(8.dp))
                    androidx.compose.material3.FilledTonalButton(
                        enabled = splitCount > 0 || mergeCount > 0 || linksCount > 0,
                        onClick = {
                            PersonOverrides.clear()
                            ru.example.pitervolley.data.TeamLinks.clear()
                            Repo.rebuildPersons()
                            version++
                        },
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text("Сбросить все правки")
                    }
                    Text(
                        "Сброс вернёт автоматическую группировку по ФИО и году рождения. " +
                            "Избранное, дивизионы и расписание не изменятся — поменяется только то, " +
                            "какие записи считаются одним человеком.",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}

@Composable
private fun ReminderSwitch(
    title: String,
    subtitle: String,
    checked: Boolean,
    onChange: (Boolean) -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyMedium)
            Text(
                subtitle,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Switch(checked = checked, onCheckedChange = onChange)
    }
}

@Composable
private fun DivisionPicker(selected: Set<Int>, onToggle: (Int) -> Unit) {
    val groups = listOf(
        "boys" to "Юноши",
        "girls" to "Девушки",
        "men" to "Мужчины",
        "women" to "Женщины",
    )
    Spacer(Modifier.height(4.dp))
    groups.forEach { (gender, label) ->
        val divisions = Repo.data.divisions
            .filter { it.gender == gender }
            .sortedBy { it.birthYear ?: (it.teamLabel ?: 0) }
        if (divisions.isNotEmpty()) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 8.dp, bottom = 4.dp),
            )
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                divisions.chunked(if (LocalDensity.current.fontScale > 1.15f) 3 else 4).forEach { chunk ->
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        chunk.forEach { division ->
                            FilterChip(
                                selected = division.id in selected,
                                onClick = { onToggle(division.id) },
                                label = {
                                    Text(
                                        text = division.birthYear?.toString()
                                            ?: division.teamLabel?.let { "$it-я" }.orEmpty(),
                                        style = MaterialTheme.typography.labelSmall,
                                        maxLines = 1,
                                        softWrap = false,
                                    )
                                },
                            )
                        }
                    }
                }
            }
        }
    }
}
