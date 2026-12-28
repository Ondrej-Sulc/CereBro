import {
  ButtonInteraction,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SeparatorBuilder,
  AttachmentBuilder,
} from "discord.js";
import { getChampionDataById } from "../../services/championService";
import { createChampionActionRow } from "./actionRow";
import { addChampionViewContent } from "./content";
import { createEmojiResolver } from "../../utils/emojiResolver";
import { CLASS_COLOR } from "./view";
import { getChampionViewThumbnail } from "./viewThumbnail";

export async function handleChampionPageSwitch(interaction: ButtonInteraction) {
  await interaction.deferUpdate();

  const [_, championId, view, pageStr] =
    interaction.customId.split(":");
  const page = parseInt(pageStr, 10);

  const champion = await getChampionDataById(parseInt(championId, 10));
  if (!champion) {
    return;
  }

  const newThumbnail = await getChampionViewThumbnail(champion, view);

  const newThumbnailFileName = `${champion.name
    .replace(/[^a-zA-Z0-9]/g, "_")
    .toLowerCase()}_${view}_${Date.now()}.png`;
  const newAttachment = new AttachmentBuilder(newThumbnail, {
    name: newThumbnailFileName,
  });

  const container = new ContainerBuilder();
  container.setAccentColor(CLASS_COLOR[champion.class]);

  const thumbnailGallery = new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder()
      .setDescription(`**${champion.name}**`)
      .setURL(`attachment://${newThumbnailFileName}`)
  );
  container.addMediaGalleryComponents(thumbnailGallery);

  addChampionViewContent(container, champion, view, createEmojiResolver(interaction.client), page);

  container.addSeparatorComponents(new SeparatorBuilder());
  const viewActionRows = createChampionActionRow(
    champion.id.toString(),
    view
  );
  container.addActionRowComponents(...viewActionRows);

  await interaction.editReply({
    components: [container],
    files: [newAttachment],
    flags: [MessageFlags.IsComponentsV2],
  });
}
