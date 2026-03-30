mod account;
mod error;
mod folder;
mod message;

pub use account::Account;
pub use error::CoreError;
pub use folder::{Folder, SpecialUse};
pub use message::{Address, Attachment, Envelope, FetchedMessage, Flag, Message, OutgoingMessage};
